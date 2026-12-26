/**
 * Écritures du formulaire d'une série (T12), toutes par la porte. Une saisie = UNE transaction
 * (`porte.ecrireEnsemble`) : la série PUIS ses occupations. Règles du serveur :
 * apps/api/src/sync/serie.ts (T10e), rejouées ici avant d'écrire (`validerSerie`,
 * `validerOccupation`) : une ligne que le serveur refuserait n'entre jamais dans la file d'envoi.
 *
 * Jamais d'écriture dans `modification` (le serveur seul l'écrit), jamais de DELETE ni de
 * REPLACE : une suppression pose `supprime_le`. Jamais d'écriture sur une occupation qui n'est pas
 * celle de la série (plantation, couverture). Identifiants : UUID v7.
 */
import { creerGenerateurId, ECRITURES_MAX_PAR_LOT, validerOccupation, validerSerie, type DatesSerie, type Serie, type TypeAncreSerie } from '@planif/core';
import type { OrdreEcriture, PorteDonnees, VerificationEcriture } from '@planif/sync';
import { instantHorodatage } from '@planif/sync/horodatage';
import { entreeAnnulable, lireEtatSerie, lireModificationsOccupations, type EtatSerie, type Modification } from './donnees.ts';
import { dire, ecrireOuConvertir, type Converti } from '../hors-sol/convertir.ts';
import { etatSerieValide } from '../../donnees/etat-serie.ts';
import { preuvesDePlantation, seriesPlantees, type PreuveDePlantation } from '../plan/preuves.ts';

/** Une ligne refusée par les règles du serveur : jamais écrite. */
export class SerieRefusee extends Error {
  override readonly name = 'SerieRefusee';
}

type Valeur = string | number | null;
type Ligne = Readonly<Record<string, Valeur>>;

/** Colonnes d'une série écrites par le téléphone (hors id, ferme et horodatages). */
const COLONNES_SERIE = [
  'saison_id',
  'espece_id',
  'variete_id',
  'itineraire_id',
  'parametres',
  'ancre_type',
  'ancre_date',
  'prevu_semis_pepiniere',
  'prevu_mise_en_place',
  'prevu_debut_recolte',
  'prevu_fin_recolte',
  'longueur_m',
  'nombre_plants',
  'statut',
  'rotation_acceptee',
  'supprime_le',
] as const;

const COLONNES_OCCUPATION = [
  'emplacement_id',
  'serie_id',
  'plantation_id',
  'evenement_id',
  'longueur_m',
  'nombre_places',
  'position_m',
  'prevu_du',
  'prevu_au',
  'reel_du',
  'reel_au',
  'supprime_le',
] as const;

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export interface ContexteEcriture {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly maintenant: () => Date;
}

/** Générateur d'UUID v7 sur l'horloge du formulaire. */
export function generateur(maintenant: () => Date): () => string {
  const nouvel = creerGenerateurId({ horloge: () => maintenant().getTime(), aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
  return () => nouvel<'Serie'>();
}

function serieValide(l: Ligne): Serie {
  const r = validerSerie({ ...l });
  if (!r.ok) throw new SerieRefusee(r.erreur.message);
  return r.valeur;
}

function occupationValide(l: Ligne, serie: Serie, datesDeLaSerie: boolean): void {
  const r = validerOccupation({ ...l }, serie, { datesDeLaSerie });
  if (!r.ok) throw new SerieRefusee(r.erreur.message);
}

function inserer(table: 'serie' | 'occupation', l: Ligne): OrdreEcriture {
  const colonnes = Object.keys(l);
  return { sql: `INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, parametres: colonnes.map((c) => l[c] ?? null) };
}

/** UPDATE des seules colonnes changées (et modifie_le) ; null si rien ne change. */
function mettreAJour(table: 'serie' | 'occupation', avant: Ligne, apres: Ligne, horodatage: string): OrdreEcriture | null {
  const changees = Object.keys(apres).filter((c) => (apres[c] ?? null) !== (avant[c] ?? null));
  if (changees.length === 0) return null;
  return {
    sql: `UPDATE ${table} SET ${changees.map((c) => `${c} = ?`).join(', ')}, modifie_le = ? WHERE id = ?`,
    parametres: [...changees.map((c) => apres[c] ?? null), horodatage, avant.id ?? null],
  };
}

function extraire(l: Ligne, colonnes: readonly string[]): Record<string, Valeur> {
  const r: Record<string, Valeur> = {};
  for (const c of colonnes) r[c] = l[c] ?? null;
  return r;
}

// ── Ce qu'une écriture a changé (pour « Annuler », N5) ───────────────────────────────────────

/**
 * Une ligne écrite : les colonnes changées, leurs valeurs d'avant et celles que nous avons
 * écrites, et `supprime_le` après notre écriture. « Annuler » ne ramène que cela (règle de T24,
 * décision 9 : apps/web/src/ecrans/itineraires/ecritures.ts, `ramener`).
 */
export interface LigneEcrite {
  readonly table: 'serie' | 'occupation';
  readonly id: string;
  readonly avant: Readonly<Record<string, Valeur>>;
  readonly apres: Readonly<Record<string, Valeur>>;
  readonly supprimeLe: Valeur;
  /** Occupation insérée par nous : « Annuler » la supprime doucement. */
  readonly creee: boolean;
}

/** Ce qu'une saisie a écrit sur une série et ses occupations. */
export interface EcritureSerie {
  readonly serieId: string;
  readonly lignes: readonly LigneEcrite[];
}

/** Trace d'un UPDATE : les seules colonnes qui changent ; null si rien ne change. */
function trace(table: 'serie' | 'occupation', avant: Ligne, valeurs: Readonly<Record<string, Valeur>>): LigneEcrite | null {
  const changees = Object.keys(valeurs).filter((c) => (valeurs[c] ?? null) !== (avant[c] ?? null));
  if (changees.length === 0) return null;
  const a: Record<string, Valeur> = {};
  const b: Record<string, Valeur> = {};
  for (const c of changees) {
    a[c] = avant[c] ?? null;
    b[c] = valeurs[c] ?? null;
  }
  const supprimeLe = 'supprime_le' in b ? (b.supprime_le ?? null) : (avant.supprime_le ?? null);
  return { table, id: String(avant.id), avant: a, apres: b, supprimeLe, creee: false };
}

/** Trace d'une occupation insérée : ce qui compte pour la reconnaître intacte. */
function traceInsertion(o: Ligne): LigneEcrite {
  const apres = extraire(o, ['emplacement_id', 'longueur_m', 'prevu_du', 'prevu_au', 'supprime_le']);
  return { table: 'occupation', id: String(o.id), avant: {}, apres, supprimeLe: null, creee: true };
}

/** UPDATE des colonnes `valeurs` d'une ligne tracée. */
function ordreTrace(t: Pick<LigneEcrite, 'table' | 'id'>, valeurs: Readonly<Record<string, Valeur>>, iso: string): OrdreEcriture {
  const cles = Object.keys(valeurs);
  return { sql: `UPDATE ${t.table} SET ${cles.map((c) => `${c} = ?`).join(', ')}, modifie_le = ? WHERE id = ?`, parametres: [...cles.map((c) => valeurs[c] ?? null), iso, t.id] };
}

// ── Plus d'un envoi (T174) ───────────────────────────────────────────────────────────────────

/** Écritures par envoi d'un retour découpé : le reste des 500 est pour les dates réelles et les pains que la porte ou la conversion ajoutent. */
const PAR_ENVOI = 250;

/**
 * Découpe en envois de `taille` ordres au plus, le premier portant le reste : le dernier, où se trouve le statut de la
 * série, ne part jamais seul.
 */
export function decouper<T>(l: readonly T[], taille: number): readonly (readonly T[])[] {
  const lots: T[][] = [];
  for (let fin = l.length; fin > 0; fin -= taille) lots.unshift(l.slice(Math.max(0, fin - taille), fin));
  return lots;
}

/** Écrit en un envoi tant qu'il tient, sinon en plusieurs. Rend ce qui a été converti en route. */
async function ecrireParEnvois(porte: PorteDonnees, ordres: readonly OrdreEcriture[], unSeulJusqua: number): Promise<string | null> {
  const convertis: string[] = [];
  for (const lot of ordres.length <= unSeulJusqua ? [ordres] : decouper(ordres, PAR_ENVOI)) {
    const dit = await ecrireOuConvertir(porte, lot);
    if (dit !== null) convertis.push(dit);
  }
  return convertis.length === 0 ? null : convertis.join(' ; ');
}

// ── Enregistrer ──────────────────────────────────────────────────────────────────────────────

/** Place d'une occupation : des mètres sur une planche, des pains sur une gouttière (T51). */
export type PlaceAEcrire =
  /** `positionM` (T144) : où elle commence sur la planche ; null : pas noté. */
  | { readonly id: string; readonly unite: 'longueur'; readonly longueurM: number; readonly positionM?: number | null }
  | { readonly id: string; readonly unite: 'pains'; readonly pains: number };

/** Colonnes de la place d'une occupation. */
function colonnesPlace(e: PlaceAEcrire): { readonly longueur_m: number | null; readonly nombre_places: number | null; readonly position_m: number | null } {
  return e.unite === 'longueur' ? { longueur_m: e.longueurM, nombre_places: null, position_m: e.positionM ?? null } : { longueur_m: null, nombre_places: e.pains, position_m: null };
}

export interface SerieAEcrire {
  readonly saisonId: string;
  readonly especeId: string;
  readonly varieteId: string | null;
  readonly itineraireId: string;
  /** Instantané fidèle (texte JSON de l'itinéraire, jamais retouché). */
  readonly parametresTexte: string;
  readonly ancre: TypeAncreSerie;
  readonly ancreDate: string;
  readonly dates: DatesSerie;
  /** Planches et longueurs (m), ou gouttières et pains occupés (T51). */
  readonly emplacements: readonly PlaceAEcrire[];
  /** Taille de la série : mètres de planche, ou (T51, en contenants) nombre de plants calculé. */
  readonly taille: { readonly unite: 'longueur'; readonly longueurM: number } | { readonly unite: 'plants'; readonly nombrePlants: number };
  /** Texte JSON de la décision de rotation, ou null. */
  readonly rotationAcceptee: string | null;
}

function colonnesSerie(s: SerieAEcrire): Record<string, Valeur> {
  return {
    saison_id: s.saisonId,
    espece_id: s.especeId,
    variete_id: s.varieteId,
    itineraire_id: s.itineraireId,
    parametres: s.parametresTexte,
    ancre_type: s.ancre,
    ancre_date: s.ancreDate,
    prevu_semis_pepiniere: s.dates.semisPepiniere ?? null,
    prevu_mise_en_place: s.dates.miseEnPlace,
    prevu_debut_recolte: s.dates.debutRecolte,
    prevu_fin_recolte: s.dates.finRecolte,
    longueur_m: s.taille.unite === 'longueur' ? s.taille.longueurM : null,
    nombre_plants: s.taille.unite === 'plants' ? s.taille.nombrePlants : null,
  };
}

function nouvelleOccupation(ctx: ContexteEcriture, id: string, serieId: string, e: PlaceAEcrire, d: DatesSerie, iso: string): Ligne {
  return {
    id,
    ferme_id: ctx.fermeId,
    emplacement_id: e.id,
    serie_id: serieId,
    plantation_id: null,
    evenement_id: null,
    ...colonnesPlace(e),
    prevu_du: d.miseEnPlace,
    prevu_au: d.finRecolte,
    reel_du: null,
    reel_au: null,
    cree_le: iso,
    modifie_le: iso,
    supprime_le: null,
  };
}

/** Création : INSERT serie puis une INSERT occupation par planche. Rend l'id de la série. */
export async function creerSerie(ctx: ContexteEcriture, s: SerieAEcrire): Promise<string> {
  const { id, ordres } = preparerCreation(ctx, s);
  await ctx.porte.ecrireEnsemble(ordres);
  return id;
}

/** Les ordres d'une création, pour l'écrire dans une transaction avec autre chose (dictée, T105). */
export function preparerCreation(ctx: ContexteEcriture, s: SerieAEcrire): { readonly id: string; readonly ordres: readonly OrdreEcriture[] } {
  const iso = ctx.maintenant().toISOString();
  const nouvelId = generateur(ctx.maintenant);
  const id = nouvelId();
  const serie: Ligne = {
    id,
    ferme_id: ctx.fermeId,
    ...colonnesSerie(s),
    statut: 'prevue',
    rotation_acceptee: s.rotationAcceptee,
    cree_le: iso,
    modifie_le: iso,
    supprime_le: null,
  };
  const lue = serieValide(serie);
  const ordres: OrdreEcriture[] = [inserer('serie', serie)];
  for (const e of s.emplacements) {
    const o = nouvelleOccupation(ctx, nouvelId(), id, e, s.dates, iso);
    occupationValide(o, lue, true);
    ordres.push(inserer('occupation', o));
  }
  return { id, ordres };
}

/**
 * Modification : UPDATE serie (colonnes changées) puis les occupations : UPDATE de celles des
 * planches gardées, INSERT pour une planche ajoutée, suppression douce pour une planche retirée.
 * Rend l'état d'avant (pour « Annuler »).
 */
export async function modifierSerie(ctx: ContexteEcriture, serieId: string, s: SerieAEcrire): Promise<EcritureSerie> {
  const avant = await lireEtatSerie(ctx.porte, serieId);
  if (avant === null) throw new SerieRefusee('série introuvable');
  const iso = ctx.maintenant().toISOString();
  const nouvelId = generateur(ctx.maintenant);
  const apresSerie: Ligne = { ...avant.serie, ...colonnesSerie(s), rotation_acceptee: s.rotationAcceptee, modifie_le: iso };
  const lue = serieValide(apresSerie);
  const ordres: OrdreEcriture[] = [];
  const lignes: LigneEcrite[] = [];
  const noter = (t: LigneEcrite | null) => {
    if (t === null) return;
    ordres.push(ordreTrace(t, t.apres, iso));
    lignes.push(t);
  };
  noter(trace('serie', avant.serie, extraire(apresSerie, COLONNES_SERIE)));

  const actives = avant.occupations.filter((o) => o.supprime_le === null);
  const gardees = new Set<string>();
  for (const e of s.emplacements) {
    // Deux morceaux d'une même planche (T144) : chacun retrouve le sien, à sa place.
    const libres = actives.filter((o) => o.emplacement_id === e.id && !gardees.has(String(o.id)));
    const existante = libres.find((o) => (o.position_m ?? null) === colonnesPlace(e).position_m) ?? libres[0];
    if (existante === undefined) {
      const o = nouvelleOccupation(ctx, nouvelId(), serieId, e, s.dates, iso);
      occupationValide(o, lue, true);
      ordres.push(inserer('occupation', o));
      lignes.push(traceInsertion(o));
      continue;
    }
    gardees.add(String(existante.id));
    const apres: Ligne = { ...existante, ...colonnesPlace(e), prevu_du: s.dates.miseEnPlace, prevu_au: s.dates.finRecolte };
    occupationValide(apres, lue, true);
    noter(trace('occupation', existante, extraire(apres, COLONNES_OCCUPATION)));
  }
  for (const o of actives) {
    if (gardees.has(String(o.id))) continue;
    noter(trace('occupation', o, { supprime_le: iso }));
  }
  await ctx.porte.ecrireEnsemble(ordres);
  return { serieId, lignes };
}

// ── Jamais plantée (T157) ────────────────────────────────────────────────────────────────────

/** Une mise en place, une récolte ou un arrachage vient d'être noté : elle a existé, rien n'est retiré. Un traitement n'en est pas la preuve. */
export class SeriePlantee extends Error {}

/**
 * « Jamais plantée » : la série est abandonnée, ses planches lui sont retirées (suppression douce), rien ne s'efface.
 * Prépare sans écrire : plusieurs séries tiennent dans une transaction, avec `verifier`.
 *
 * Les planches d'abord, le statut en dernier (T174) : coupée entre deux envois, la culture est encore au plan avec les
 * planches qui lui restent, et la même question se repose. `debut` : ce qu'un essai coupé avait déjà retiré ; repris
 * avec le même instant, pour que tout s'annule, ou se rétablisse, d'un bloc.
 */
export async function preparerAbandon(ctx: ContexteEcriture, serieId: string, debut?: EcritureSerie): Promise<{ readonly ecriture: EcritureSerie; readonly ordres: readonly OrdreEcriture[] } | null> {
  const avant = await lireEtatSerie(ctx.porte, serieId);
  if (avant?.serie.supprime_le !== null || avant.serie.ferme_id !== ctx.fermeId) return null;
  const dejaRetirees =
    avant.serie.statut === 'abandonnee'
      ? []
      : (debut?.lignes ?? []).filter((l) => l.table === 'occupation' && typeof l.apres.supprime_le === 'string' && avant.occupations.some((o) => o.id === l.id && o.supprime_le === l.apres.supprime_le));
  const iso = ctx.maintenant().toISOString();
  const retireLe = dejaRetirees[0]?.apres.supprime_le ?? iso;
  const lignes = [...avant.occupations.filter((o) => o.supprime_le === null).map((o) => trace('occupation', o, { supprime_le: retireLe })), trace('serie', avant.serie, { statut: 'abandonnee' })].filter((t) => t !== null);
  return { ecriture: { serieId, lignes: [...dejaRetirees, ...lignes] }, ordres: lignes.map((t) => ordreTrace(t, t.apres, iso)) };
}

/** À vérifier dans la transaction : un autre onglet a pu noter une plantation entre-temps. */
export const verifierJamaisPlantees =
  (fermeId: string, serieIds: readonly string[]): VerificationEcriture =>
  async (lire) => {
    if ((await seriesPlantees(lire, fermeId, serieIds)).size > 0) throw new SeriePlantee('une de ces cultures vient d’être notée en terre');
  };

/** Pourquoi une planche ne revient pas : plus dans la ferme ; la plantation notée en nomme d'autres ; retirée à un autre moment. */
export type RaisonDeRester = 'supprimee' | 'pas_plantee' | 'retiree_avant';

/** Ce que « Rétablir la culture » rendrait (T174), dit avant de le faire. */
export interface Retablissement {
  readonly serieId: string;
  /** Emplacements que la culture retrouve. */
  readonly reviennent: readonly string[];
  /** Emplacements qu'elle a eus et ne retrouve pas : retirés avant, ou supprimés de la ferme depuis. */
  readonly restent: readonly { readonly emplacementId: string; readonly raison: RaisonDeRester }[];
  /** La saisie qui dit la culture plantée. */
  readonly preuve: PreuveDePlantation;
  readonly ecriture: EcritureSerie;
}

/**
 * Prépare le retour d'une culture retirée par « Jamais plantée », ici ou sur un autre téléphone, d'après la base seule :
 * les planches que la plantation notée nomme reviennent, aux dates de la série. Si une mise en place n'en nomme aucune, ou
 * aucune de la série : aussi celles retirées ensemble, au plus près de la dernière modification de la série (son abandon). Le journal n'est pas
 * touché. Null : plus rien à rétablir dans cette ferme, ou aucune saisie ne dit la culture plantée.
 */
export async function preparerRetablissement(ctx: Pick<ContexteEcriture, 'porte' | 'fermeId'>, serieId: string): Promise<Retablissement | null> {
  const etat = await lireEtatSerie(ctx.porte, serieId);
  if (etat?.serie.ferme_id !== ctx.fermeId || etat.serie.statut !== 'abandonnee' || (etat.serie.supprime_le ?? null) !== null) return null;
  const preuve = (await preuvesDePlantation((sql, p) => ctx.porte.lire(sql, p), ctx.fermeId, [serieId])).get(serieId);
  if (preuve === undefined) return null;
  const siennes = etat.occupations.filter((o) => o.ferme_id === ctx.fermeId);
  const retirees = siennes.filter((o) => o.supprime_le !== null);
  // Au plus près, pas égal : au retour du serveur, la série porte l'heure de l'envoi, ses planches celle du geste.
  const ecart = (o: Ligne): number => Math.abs(instantHorodatage(o.supprime_le) - instantHorodatage(etat.serie.modifie_le));
  const abandon = retirees.reduce<Ligne | null>((pres, o) => (pres === null || ecart(o) < ecart(pres) ? o : pres), null)?.supprime_le;
  const plantees = new Set(preuve.planches.map((id) => id.toLowerCase()));
  const estPlantee = (o: Ligne): boolean => plantees.has(String(o.emplacement_id).toLowerCase());
  // Retirée puis remise plus tôt, une planche a plusieurs lignes : la dernière retirée, ou ses morceaux retirés ensemble (T144).
  const derniereDe = new Map<string, number>();
  for (const o of retirees) derniereDe.set(String(o.emplacement_id), Math.max(derniereDe.get(String(o.emplacement_id)) ?? 0, instantHorodatage(o.supprime_le)));
  const occupees = new Set(siennes.filter((o) => o.supprime_le === null).map((o) => String(o.emplacement_id)));
  const toutes = preuve.touteLaSerie || !siennes.some(estPlantee);
  const revient = (o: Ligne): boolean =>
    (toutes && instantHorodatage(o.supprime_le) === instantHorodatage(abandon)) || (estPlantee(o) && !occupees.has(String(o.emplacement_id)) && instantHorodatage(o.supprime_le) === derniereDe.get(String(o.emplacement_id)));
  const vivants = new Set(
    (await ctx.porte.lire<{ readonly id: string }>('SELECT id FROM emplacement WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ? AND supprime_le IS NULL', [JSON.stringify(siennes.map((o) => o.emplacement_id)), ctx.fermeId])).map((l) => l.id),
  );
  const rendues = retirees.filter((o) => revient(o) && vivants.has(String(o.emplacement_id)));
  // Déjà revenues : un essai coupé entre deux envois.
  const reviennent = new Set([...siennes.filter((o) => o.supprime_le === null), ...rendues].map((o) => String(o.emplacement_id)));
  const { serie } = etat;
  const lignes = [
    ...rendues.map((o) => trace('occupation', o, { supprime_le: null, prevu_du: serie.prevu_mise_en_place ?? null, prevu_au: serie.prevu_fin_recolte ?? null })),
    // En dernier : coupé entre deux envois, elle est encore signalée, et le même geste finit.
    trace('serie', serie, { statut: 'prevue' }),
  ].filter((t) => t !== null);
  const restent = [...new Set(retirees.map((o) => String(o.emplacement_id)))].flatMap((emplacementId) =>
    reviennent.has(emplacementId) ? [] : [{ emplacementId, raison: !vivants.has(emplacementId) ? ('supprimee' as const) : toutes ? ('retiree_avant' as const) : ('pas_plantee' as const) }],
  );
  return { serieId, reviennent: [...reviennent], restent, preuve, ecriture: { serieId, lignes } };
}

/** Écrit ce retour, relu à l'instant ; rend de quoi l'annuler, et ce qui a dû être converti (T152). */
export async function retablir(ctx: ContexteEcriture, serieId: string): Promise<Retablissement & Partial<Converti>> {
  const r = await preparerRetablissement(ctx, serieId);
  const avant = await lireEtatSerie(ctx.porte, serieId);
  if (r === null || avant === null) throw new SerieRefusee('cette culture n’est plus à rétablir');
  const apres = (l: Ligne, table: 'serie' | 'occupation'): Ligne => ({ ...l, ...r.ecriture.lignes.find((x) => x.table === table && x.id === l.id)?.apres });
  if (!(await etatSerieValide(ctx.porte, avant, { serie: apres(avant.serie, 'serie'), occupations: avant.occupations.map((o) => apres(o, 'occupation')) }))) {
    throw new SerieRefusee('ce que la culture utilisait (saison, espèce ou variété) a été supprimé de la ferme');
  }
  const iso = ctx.maintenant().toISOString();
  return { ...r, ...dire(await ecrireParEnvois(ctx.porte, r.ecriture.lignes.map((t) => ordreTrace(t, t.apres, iso)), PAR_ENVOI)) };
}

// ── Annuler ──────────────────────────────────────────────────────────────────────────────────

/**
 * Annuler une création, dans les 10 s du bandeau : la série et ses occupations sont supprimées
 * doucement, même modifiées ailleurs entre-temps (c'est notre propre saisie ; décision 4 de T12b,
 * comme T24). Rien si elle est déjà supprimée.
 */
export async function supprimerSerieCreee(ctx: ContexteEcriture, serieId: string): Promise<null> {
  const ordres = await ordresSuppression(ctx, serieId);
  if (ordres.length > 0) await ctx.porte.ecrireEnsemble(ordres);
  return null;
}

export async function ordresSuppression(ctx: ContexteEcriture, serieId: string): Promise<readonly OrdreEcriture[]> {
  const courant = await lireEtatSerie(ctx.porte, serieId);
  if (courant === null) return [];
  const iso = ctx.maintenant().toISOString();
  const ordres: OrdreEcriture[] = [];
  const o = mettreAJour('serie', courant.serie, { supprime_le: courant.serie.supprime_le ?? iso }, iso);
  if (o !== null) ordres.push(o);
  for (const occ of courant.occupations) {
    const x = mettreAJour('occupation', occ, { supprime_le: occ.supprime_le ?? iso }, iso);
    if (x !== null) ordres.push(x);
  }
  return ordres;
}

/**
 * Ramène la série à `cible`, en une transaction. Une occupation absente de `cible` est supprimée
 * doucement. Rend ce qui a été écrit (pour « Annuler » l'annulation).
 */
export async function ramenerSerie(ctx: ContexteEcriture, serieId: string, cible: EtatSerie): Promise<EcritureSerie & Partial<Converti>> {
  const courant = await lireEtatSerie(ctx.porte, serieId);
  if (courant === null) return { serieId, lignes: [] };
  const iso = ctx.maintenant().toISOString();
  const lignes: LigneEcrite[] = [];
  const serie = serieValide({ ...courant.serie, ...extraire(cible.serie, COLONNES_SERIE) });
  const ts = trace('serie', courant.serie, extraire(cible.serie, COLONNES_SERIE));
  if (ts !== null) lignes.push(ts);
  const serieSupprimee = serie.supprimeLe !== null;
  for (const occ of courant.occupations) {
    const avant = cible.occupations.find((x) => x.id === occ.id);
    let valeurs: Record<string, Valeur>;
    if (avant === undefined) valeurs = { supprime_le: occ.supprime_le ?? iso };
    else {
      valeurs = extraire(avant, COLONNES_OCCUPATION);
      if (serieSupprimee && valeurs.supprime_le === null) valeurs.supprime_le = iso;
      if (valeurs.supprime_le === null) occupationValide({ ...occ, ...valeurs }, serie, true);
    }
    const t = trace('occupation', occ, valeurs);
    if (t !== null) lignes.push(t);
  }
  const converti = lignes.length > 0 ? await ecrireOuConvertir(ctx.porte, lignes.map((t) => ordreTrace(t, t.apres, iso))) : null;
  return { serieId, lignes, ...dire(converti) };
}

/** Message d'une annulation incomplète (N5, règle de T24) : contient « modifié entre-temps ». */
export function messageModifieAilleurs(n: number): string {
  return `ce qui a été modifié entre-temps sur un autre téléphone est gardé tel quel (${String(n)} ${n > 1 ? 'lignes' : 'ligne'})`;
}

/**
 * « Annuler » du bandeau (N5, règle de T24, décision 9), en UNE transaction, colonne par colonne :
 *   - une ligne n'est ramenée que si chaque colonne que nous avions changée vaut encore ce que
 *     nous avions écrit et que personne ne l'a supprimée (ni ressuscitée) ; ramenée, seules ces
 *     colonnes reprennent leur valeur d'avant (ce qu'un autre téléphone a changé ailleurs reste) ;
 *   - une ligne que notre écriture n'a finalement pas changée (elle vaut déjà l'avant) est ignorée ;
 *   - l'état d'après l'annulation (série et toutes ses occupations : écrites ailleurs, laissées,
 *     ramenées) doit passer `etatSerieValide`, comme en fin de lot au serveur ; sinon la série
 *     reste telle quelle, et ses occupations aussi (décisions 3, 7 et 10).
 * Rend le message à montrer si des lignes ont été laissées, sinon null.
 */
export async function defaireSerie(ctx: ContexteEcriture, ecriture: EcritureSerie): Promise<string | Converti | null> {
  if (ecriture.lignes.length === 0) return null;
  const courant = await lireEtatSerie(ctx.porte, ecriture.serieId);
  if (courant === null) return messageModifieAilleurs(ecriture.lignes.length);
  const iso = ctx.maintenant().toISOString();
  const vaut = (c: Ligne, valeurs: Readonly<Record<string, Valeur>>) => Object.keys(valeurs).every((k) => (c[k] ?? null) === (valeurs[k] ?? null));
  const ligneCourante = (l: LigneEcrite): Ligne | null => (l.table === 'serie' ? courant.serie : (courant.occupations.find((o) => o.id === l.id) ?? null));

  // Ce que chaque ligne deviendrait : null = ignorée (déjà comme avant), 'laissee', ou les valeurs à remettre.
  type Decision = Readonly<Record<string, Valeur>> | 'laissee' | null;
  const aRemettre = (d: Decision | undefined): Readonly<Record<string, Valeur>> => (d === null || d === undefined || d === 'laissee' ? {} : d);
  const decisions = ecriture.lignes.map((l): Decision => {
    const c = ligneCourante(l);
    if (c === null) return 'laissee';
    if (!l.creee && vaut(c, l.avant)) return null;
    const intacte = vaut(c, l.apres) && (c.supprime_le ?? null) === l.supprimeLe;
    if (!intacte) return 'laissee';
    return l.creee ? { supprime_le: iso } : l.avant;
  });

  const indexSerie = ecriture.lignes.findIndex((l) => l.table === 'serie');
  const decisionSerie = indexSerie < 0 ? null : decisions[indexSerie];
  // La série et ses occupations telles qu'elles seraient après l'annulation, vérifiées comme la
  // fin de lot du serveur (décision 10) ; sinon tout reste tel quel.
  const serieApres = { ...courant.serie, ...aRemettre(decisionSerie) };
  const occupationsApres = courant.occupations.map((o) => {
    const i = ecriture.lignes.findIndex((l) => l.table === 'occupation' && l.id === o.id);
    return i < 0 ? o : { ...o, ...aRemettre(decisions[i]) };
  });
  const serieLaissee = decisionSerie === 'laissee' || !(await etatSerieValide(ctx.porte, courant, { serie: serieApres, occupations: occupationsApres }));

  const ordres: OrdreEcriture[] = [];
  let laissees = 0;
  ecriture.lignes.forEach((l, i) => {
    const d = decisions[i];
    if (d === null || d === undefined) return;
    if (d === 'laissee' || serieLaissee) {
      laissees++;
      return;
    }
    ordres.push(ordreTrace(l, d, iso));
  });
  // Un envoi, sauf pour une culture retirée de plus de planches qu'il n'en porte (T174) : ses planches d'abord, son statut
  // en dernier, dans l'ordre de la trace.
  const converti = ordres.length > 0 ? await ecrireParEnvois(ctx.porte, ordres, ECRITURES_MAX_PAR_LOT) : null;
  return laissees === 0 ? dire(converti) : messageModifieAilleurs(laissees);
}

/** Valeur d'un `avant` de Postgres (to_jsonb) au format local : jsonb en texte, instants en toISOString. */
function valeurLocale(colonne: string, v: unknown): Valeur {
  if (v === null || v === undefined) return null;
  if (colonne === 'parametres' || colonne === 'rotation_acceptee') return typeof v === 'string' ? v : JSON.stringify(v);
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    if (INSTANT.test(v)) {
      const t = Date.parse(v.replace(/(\.\d{3})\d+/, '$1'));
      return Number.isNaN(t) ? v : new Date(t).toISOString();
    }
    return v;
  }
  return JSON.stringify(v);
}

function depuisPostgres(avant: Readonly<Record<string, unknown>>, colonnes: readonly string[], base: Ligne): Ligne {
  const r: Record<string, Valeur> = { ...base };
  for (const c of colonnes) if (c in avant) r[c] = valeurLocale(c, avant[c]);
  return r;
}

/**
 * Annuler l'entrée `entree` de l'historique : la série et ses occupations reviennent à leur état
 * juste avant son horodatage (ce qui défait aussi les entrées plus récentes), en une transaction.
 * Rend ce qui a été écrit (pour annuler l'annulation).
 */
export async function annulerEntree(ctx: ContexteEcriture, serieId: string, entree: Modification): Promise<EcritureSerie & Partial<Converti>> {
  // Seule une création mène à la suppression douce ; un `avant` illisible ne s'annule pas.
  if (!entreeAnnulable(entree)) throw new SerieRefusee('cette ligne de l’historique est illisible');
  const courant = await lireEtatSerie(ctx.porte, serieId);
  if (courant === null) throw new SerieRefusee('série introuvable');
  const modifications = await lireModificationsOccupations(ctx.porte, serieId);
  const serie =
    entree.operation === 'creation'
      ? { ...courant.serie, supprime_le: courant.serie.supprime_le ?? ctx.maintenant().toISOString() }
      : depuisPostgres(entree.avant ?? {}, COLONNES_SERIE, courant.serie);
  const occupations = courant.occupations.map((occ) => {
    // La plus ancienne ligne de cette occupation depuis l'horodatage de l'entrée.
    const premiere = modifications.find((m) => m.ligneId === occ.id && m.instant >= entree.instant);
    if (premiere === undefined) return occ;
    if (premiere.operation === 'creation') return { ...occ, supprime_le: occ.supprime_le ?? ctx.maintenant().toISOString() };
    if (premiere.avant === null) throw new SerieRefusee('une ligne de l’historique d’une planche est illisible');
    return depuisPostgres(premiere.avant, COLONNES_OCCUPATION, occ);
  });
  return ramenerSerie(ctx, serieId, { serie, occupations });
}
