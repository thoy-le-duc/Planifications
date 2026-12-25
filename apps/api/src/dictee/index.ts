/**
 * T105 — POST /fermes/:id/dictee : une phrase dictée → des actions PROPOSÉES. Aucune écriture dans les
 * tables de la ferme : le téléphone écrit après « Valider », par ses chemins habituels.
 *
 * Isolement : jeton obligatoire, appartenance à la ferme du chemin relue en base (404 sinon), et toute
 * lecture filtrée sur cette ferme (ou la bibliothèque commune, `ferme_id` nul). Le modèle ne reçoit que
 * la phrase et des noms, ne rend que des mots ; le cœur (`verifierProposition`) en tire les identifiants
 * parmi ceux lus ici. Le journal du serveur ne reçoit qu'une raison et un statut.
 * Contrat : packages/core/src/dictee/test/contrat.ts.
 */
import { analyserDate, type Id } from '@planif/core';
import { sansArrachage, sansSaisies, TEXTE_DICTE_MAX, verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { especesHomonymes, especesSansDoublon, planchesSurLePlan, porteurDeZone } from '@planif/core/plantation';
import { batiment, emplacement, espece, itineraire, occupation, plantation, roleDansLaFerme, variete, zone } from '@planif/db';
import { appelAssistant } from '@planif/db/securite';
import { and, asc, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { garde, type VariablesAuthentifiees } from '../auth/garde.ts';
import { estUuid } from '../auth/jetons.ts';
import type { Contexte } from '../dependances.ts';
import { lireCorps } from '../http.ts';
import { libreSelonFenetre, secondesAvant } from '../limites.ts';
import { interroger, type Jetons } from './deepseek.ts';

const HEURE = 60 * 60_000;
/** Appels au modèle au plus, par compte et par heure glissante, toutes fermes confondues. */
export const DICTEES_PAR_HEURE = 30;
/** Le nombre de jetons par appel est gardé un peu plus d'un an, pour suivre le coût. */
const GARDE_APPELS_MS = 400 * 24 * HEURE;
const GESTES_MAX = 20;

/** T154 : les gestes que le téléphone sait afficher ; null : mal formé. Un geste inconnu d'ici est ignoré. */
function lireGestes(v: unknown): ReadonlySet<string> | null {
  if (v === undefined) return new Set();
  return Array.isArray(v) && v.length <= GESTES_MAX && v.every((g): g is string => typeof g === 'string') ? new Set(v) : null;
}

/**
 * Ce que la dictée connaît de la ferme : lignes non supprimées, de cette ferme ou de la bibliothèque commune. Entre
 * homonymes, la première compte : rangées octet par octet (COLLATE "C"), pareil sur toutes les bases.
 */
async function lireFerme(db: Contexte['db'], fermeId: Id<'Ferme'>, aujourdhui: string): Promise<FermeDictee> {
  const rangs = sql<string | null>`${itineraire.parametres} #>> '{densite,rangsParPlanche}'`;
  const [zones, emplacements, especes, varietes, itineraires, batiments, enPlace] = await Promise.all([
    db.select({ id: zone.id, nom: zone.nom, zoneParenteId: zone.zoneParenteId, contour: zone.contour }).from(zone).where(and(eq(zone.fermeId, fermeId), isNull(zone.supprimeLe))).orderBy(asc(zone.nom), asc(zone.id)),
    db
      .select({
        id: emplacement.id,
        zoneId: emplacement.zoneId,
        code: emplacement.code,
        sorte: emplacement.sorte,
        placementXM: emplacement.placementXM,
        placementYM: emplacement.placementYM,
        orientationDeg: emplacement.orientationDeg,
      })
      .from(emplacement)
      .where(
        and(
          eq(emplacement.fermeId, fermeId),
          isNull(emplacement.supprimeLe),
          sql`(${emplacement.actifAu} IS NULL OR ${emplacement.actifAu} > ${aujourdhui}::date)`,
        ),
      )
      .orderBy(asc(emplacement.code), asc(emplacement.id)),
    db.select({ id: espece.id, nom: espece.nom, perenne: espece.perenne, fermeId: espece.fermeId }).from(espece).where(and(or(eq(espece.fermeId, fermeId), isNull(espece.fermeId)), isNull(espece.supprimeLe))).orderBy(sql`${espece.fermeId} IS NULL`, sql`${espece.nom} COLLATE "C"`, asc(espece.id)),
    db.select({ id: variete.id, especeId: variete.especeId, nom: variete.nom }).from(variete).where(and(or(eq(variete.fermeId, fermeId), isNull(variete.fermeId)), isNull(variete.supprimeLe))).orderBy(sql`${variete.fermeId} IS NULL`, sql`${variete.nom} COLLATE "C"`, asc(variete.id)),
    db.select({ especeId: itineraire.especeId, varieteId: itineraire.varieteId, rangs }).from(itineraire).where(and(or(eq(itineraire.fermeId, fermeId), isNull(itineraire.fermeId)), isNull(itineraire.supprimeLe))),
    db.select({ zoneId: batiment.zoneId, x: batiment.centreXM, y: batiment.centreYM, orientationDeg: batiment.orientationDeg }).from(batiment).where(and(eq(batiment.fermeId, fermeId), isNull(batiment.supprimeLe), isNotNull(batiment.zoneId))).orderBy(asc(batiment.nom), asc(batiment.id)),
    // T142 : les planches d'une plantation en place, hors du « reste » ; T154 : ce qui y est en terre et peut s'arracher.
    db
      .select({ id: occupation.emplacementId, especeId: plantation.especeId, varieteId: plantation.varieteId, enTerre: sql<boolean>`${occupation.reelAu} IS NULL AND ${plantation.dateArrachage} IS NULL AND ${plantation.datePlantation} <= ${aujourdhui}::date` })
      .from(occupation)
      .innerJoin(plantation, and(eq(plantation.id, occupation.plantationId), eq(plantation.fermeId, fermeId), isNull(plantation.supprimeLe)))
      .where(and(eq(occupation.fermeId, fermeId), isNull(occupation.supprimeLe), sql`(${occupation.reelAu} IS NULL OR ${occupation.reelAu} > ${aujourdhui}::date)`, sql`(${plantation.dateArrachage} IS NULL OR ${plantation.dateArrachage} > ${aujourdhui}::date)`)),
  ]);
  const occupees = new Set<string>(enPlace.map((o) => o.id));
  const especesLues = especes.map((e) => ({ id: e.id, nom: e.nom, perenne: e.perenne, deLaFerme: e.fermeId !== null }));
  // Plantées sous une autre espèce du même nom que celle que la phrase désignera : la même culture.
  const homonymes = especesHomonymes(especesLues);
  const enTerre = (id: string) => enPlace.filter((o) => o.enTerre && o.id === id);
  const batis = batiments.map((b) => ({ zoneId: b.zoneId, centre: { x: b.x, y: b.y }, orientationDeg: b.orientationDeg }));
  const surPlan = new Map(
    zones.flatMap((z) => {
      const porteur = porteurDeZone(z.id, zones, batis);
      return planchesSurLePlan(porteur.zone, porteur.batiment, emplacements.filter((e) => e.zoneId === z.id)).map((p) => [p.id, p.surPlan] as const);
    }),
  );
  return {
    zones: zones.map(({ id, nom }) => ({ id, nom })),
    emplacements: emplacements.map((e) => ({
      id: e.id, zoneId: e.zoneId, code: e.code, rang: e.sorte === 'rang', surPlan: surPlan.get(e.id) ?? null, occupee: occupees.has(e.id),
      especesEnPlace: enTerre(e.id).flatMap((o) => homonymes(o.especeId)),
      varietesEnPlace: enTerre(e.id).flatMap((o) => o.varieteId ?? []),
    })),
    especes: especesSansDoublon(especesLues),
    varietes,
    itineraires: itineraires.map((i) => ({ especeId: i.especeId, varieteId: i.varieteId, rangsParPlanche: i.rangs === null ? null : Number(i.rangs) })),
  };
}

/**
 * Compte l'appel avant de le faire (un échec du modèle compte aussi). Verrou par compte : quarante
 * demandes simultanées n'en laissent passer que trente. Rend l'id de la ligne, ou le délai d'attente.
 */
async function compterAppel(ctx: Contexte, utilisateurId: string): Promise<{ readonly id: string } | { readonly attendreS: number }> {
  const maintenant = ctx.maintenant();
  const t = maintenant.getTime();
  return ctx.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`dictee:${utilisateurId}`}))`);
    const recents = await tx
      .select({ creeLe: appelAssistant.creeLe })
      .from(appelAssistant)
      .where(and(eq(appelAssistant.utilisateurId, utilisateurId), gt(appelAssistant.creeLe, new Date(t - HEURE))))
      .orderBy(asc(appelAssistant.creeLe));
    const libreA = libreSelonFenetre(recents.map((l) => l.creeLe.getTime()), DICTEES_PAR_HEURE, HEURE, t);
    if (libreA > t) return { attendreS: secondesAvant(libreA, t) };
    const id = ctx.nouvelId();
    await tx.insert(appelAssistant).values({ id, utilisateurId, creeLe: maintenant });
    if (recents.length === 0) await tx.delete(appelAssistant).where(lt(appelAssistant.creeLe, new Date(t - GARDE_APPELS_MS)));
    return { id };
  });
}

/** Le coût d'un appel : deux nombres. Un échec ici ne change pas la réponse. */
async function noterJetons(ctx: Contexte, id: string, jetons: Jetons): Promise<void> {
  if (jetons.entree === null && jetons.sortie === null) return;
  try {
    await ctx.db.update(appelAssistant).set({ jetonsEntree: jetons.entree, jetonsSortie: jetons.sortie }).where(eq(appelAssistant.id, id));
  } catch {
    ctx.journal('[dictee] nombre de jetons non enregistré');
  }
}

export function routesDictee(ctx: Contexte): Hono<{ Variables: VariablesAuthentifiees }> {
  const routes = new Hono<{ Variables: VariablesAuthentifiees }>();
  routes.post('/fermes/:id/dictee', garde(ctx), async (c) => {
    const id = c.req.param('id');
    const utilisateurId = c.get('utilisateurId');
    const fermeId = estUuid(id) ? (id.toLowerCase() as Id<'Ferme'>) : null;
    if (fermeId === null || (await roleDansLaFerme(ctx.db, utilisateurId, fermeId)) === null) return c.json({ erreur: 'ferme_introuvable' }, 404);

    const corps = await lireCorps(c);
    const texte = corps?.texte;
    const aujourdhui = corps?.aujourdhui;
    if (typeof texte !== 'string' || texte.trim() === '' || typeof aujourdhui !== 'string' || !analyserDate(aujourdhui).ok) return c.json({ erreur: 'requete_invalide' }, 400);
    const gestes = lireGestes(corps?.gestes);
    if (gestes === null) return c.json({ erreur: 'requete_invalide' }, 400);
    if (texte.length > TEXTE_DICTE_MAX) return c.json({ erreur: 'texte_trop_long' }, 400);
    if (ctx.assistant === undefined) return c.json({ erreur: 'assistant_non_configure' }, 503);

    const ferme = await lireFerme(ctx.db, fermeId, aujourdhui);
    const iciBrut = corps?.ici ?? null;
    const ici = iciBrut === null ? null : ([...ferme.emplacements, ...ferme.zones].find((l) => typeof iciBrut === 'string' && l.id === iciBrut.toLowerCase())?.id ?? undefined);
    if (ici === undefined) return c.json({ erreur: 'ici_inconnu' }, 400);

    const appel = await compterAppel(ctx, utilisateurId);
    if ('attendreS' in appel) {
      c.header('retry-after', String(appel.attendreS));
      return c.json({ erreur: 'trop_de_demandes' }, 429);
    }
    const reponse = await interroger(ctx.assistant, texte.trim(), ferme);
    await noterJetons(ctx, appel.id, reponse.jetons);
    if (!reponse.ok) {
      ctx.journal(`[dictee] ${reponse.erreur}${reponse.statut === null ? '' : ` (statut ${String(reponse.statut)})`}`);
      return c.json({ erreur: reponse.erreur }, reponse.erreur === 'assistant_trop_lent' ? 504 : 502);
    }
    const proposition = verifierProposition(reponse.brut, ferme, { aujourdhui, ici });
    if (!proposition.ok) {
      ctx.journal('[dictee] reponse_illisible (hors schéma)');
      return c.json({ erreur: 'reponse_illisible' }, 502);
    }
    const lisibles = gestes.has('arracher') ? proposition.actions : sansArrachage(proposition.actions);
    // T143b, T143d : un téléphone d'avant garde une ligne bloquée à la place d'un geste qu'il ne sait pas afficher.
    const actions = sansSaisies(lisibles, gestes);
    // T143 : l'outil et ses mots seulement, le téléphone calcule la réponse. Un téléphone d'avant n'en reçoit rien.
    if (!gestes.has('questions')) return c.json({ actions });
    const { questions, incompris } = proposition;
    return c.json({ actions, ...(questions === undefined ? {} : { questions }), ...(incompris === undefined ? {} : { incompris }) });
  });
  return routes;
}
