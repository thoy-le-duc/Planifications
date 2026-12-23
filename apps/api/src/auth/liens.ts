/**
 * Liens d'accès (T124) : un salarié rejoint la ferme, ou choisit un nouveau mot de passe, par un
 * lien que le gérant crée et lui envoie lui-même. Contrat : ./test/contrat-lien.ts.
 *
 * Sécurité :
 *   - le jeton (256 bits) n'est rendu qu'à la création ; la base n'en garde que l'empreinte, et il
 *     n'est jamais dans un chemin d'URL, un journal ni une liste ;
 *   - ce que permet un lien est revérifié au moment de l'usage, sous verrou : ni utilisé, ni
 *     révoqué, ni expiré, ferme vivante, créateur encore gérant actif, cible toujours visée ;
 *   - une invitation ne change JAMAIS le mot de passe d'un compte qui a déjà servi ;
 *   - une remise à zéro ne vise qu'un équipier dont le compte n'est membre d'aucune autre ferme :
 *     sinon un gérant prendrait la main sur les données d'une ferme voisine ;
 *   - faux, expiré, utilisé, révoqué, devenu invalide : même réponse 410.
 *
 * Ordre des verrous : ../verrous.ts.
 */
import type { Id } from '@planif/core';
import { ferme, jetonRenouvellement, membre, ROLES_MEMBRE, utilisateur, type RoleMembre } from '@planif/db';
import { lienAcces, motDePasse as tableMotDePasse, type SorteLienAcces } from '@planif/db/securite';
import { and, asc, eq, gt, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import type { Contexte } from '../dependances.ts';
import { lireCorps, normaliserEmail } from '../http.ts';
import { libreSelonFenetre, secondesAvant } from '../limites.ts';
import { transactionVerrouillee, type Transaction, type Verrous } from '../verrous.ts';
import { attenteApresEchecs, effacerEchecs, fermerSessions, limiteIp, noterEchec, ouvrirSession, verificationFactice } from './commun.ts';
import { createurDeLaFerme, fixerCreateur } from './createur.ts';
import type { VariablesAuthentifiees } from './garde.ts';
import { emettreJetonAcces, estUuid } from './jetons.ts';
import { revoquerLiens } from './membres.ts';
import { hacherMotDePasse, validerMotDePasse, verifierMotDePasse } from './mot-de-passe.ts';
import { empreinteJeton, tirerJetonLien, tirerJetonRenouvellement } from './secrets.ts';

const HEURE = 60 * 60_000;
const JOUR = 24 * HEURE;

export const DUREE_INVITATION_MS = 7 * JOUR;
export const DUREE_REMISE_A_ZERO_MS = JOUR;
/** Au plus 50 liens par gérant et par heure glissante : une équipe de saisonniers entière. */
export const LIENS_PAR_HEURE = 50;
/** Donnée personnelle (l'adresse) : un lien est effacé 30 jours après son échéance. */
export const CONSERVATION_LIEN_MS = 30 * JOUR;

type Lien = typeof lienAcces.$inferSelect;
/** Base ou transaction : `voir` lit sans verrou, `accepter` relit sous verrou. */
type Lecteur = Pick<Transaction, 'select'>;

interface Env {
  Variables: VariablesAuthentifiees;
}
type RoleDansFerme = (c: Context<Env>) => Promise<{ fermeId: Id<'Ferme'>; role: RoleMembre } | null>;

const estRole = (v: unknown): v is RoleMembre => ROLES_MEMBRE.some((r) => r === v);

// ── Règles ───────────────────────────────────────────────────────────────────────────────────

/** Liens de remise à zéro encore ouverts à cette adresse : morts dès que son mot de passe change. */
export const remisesEnAttente = (email: string) =>
  and(eq(lienAcces.email, email), eq(lienAcces.sorte, 'remise_a_zero'), isNull(lienAcces.utiliseLe), isNull(lienAcces.revoqueLe));

/** Le lien est-il en attente à cet instant (ni utilisé, ni révoqué, ni expiré) ? */
function enAttente(lien: Lien, maintenant: Date): boolean {
  return lien.utiliseLe === null && lien.revoqueLe === null && lien.expireLe.getTime() > maintenant.getTime();
}

/** Adhésions d'un compte, avec de quoi décider ; sans verrou. */
function lireAdhesions(q: Lecteur, compteId: Id<'Utilisateur'>) {
  return q
    .select({ id: membre.id, fermeId: membre.fermeId, role: membre.role, etat: membre.etat, supprimeLe: membre.supprimeLe })
    .from(membre)
    .where(eq(membre.utilisateurId, compteId))
    .orderBy(asc(membre.id));
}
type Adhesion = Awaited<ReturnType<typeof lireAdhesions>>[number];

const actif = (a: Adhesion): boolean => a.etat === 'accepte' && a.supprimeLe === null;

/**
 * Le gérant peut-il remettre à zéro le mot de passe de ce compte ? Équipier actif de sa ferme, et
 * membre d'aucune autre. Le gérant lui-même est exclu : il n'est pas équipier.
 */
function remisePermise(adhesions: readonly Adhesion[], fermeId: string): boolean {
  return adhesions.some((a) => a.fermeId === fermeId && actif(a) && a.role === 'equipier') && !adhesions.some((a) => a.fermeId !== fermeId && actif(a));
}

/** Nom de la ferme du lien, si son créateur en est encore gérant actif ; sinon null. */
async function fermeSiCreateurGerant(q: Lecteur, lien: Lien): Promise<string | null> {
  const [ligne] = await q
    .select({ nom: ferme.nom })
    .from(membre)
    .innerJoin(ferme, eq(ferme.id, membre.fermeId))
    .innerJoin(utilisateur, eq(utilisateur.id, membre.utilisateurId))
    .where(
      and(
        eq(membre.fermeId, lien.fermeId as Id<'Ferme'>),
        eq(membre.utilisateurId, lien.creePar as Id<'Utilisateur'>),
        eq(membre.role, 'gerant'),
        eq(membre.etat, 'accepte'),
        isNull(membre.supprimeLe),
        isNull(ferme.supprimeLe),
        isNull(utilisateur.supprimeLe),
      ),
    );
  return ligne?.nom ?? null;
}

interface Compte {
  readonly id: Id<'Utilisateur'>;
  readonly supprimeLe: Date | null;
  /** Empreinte du mot de passe, ou null. */
  readonly hache: string | null;
}

/** Compte d'une adresse, sans verrou. */
export async function lireCompte(q: Lecteur, email: string): Promise<Compte | null> {
  const [compte] = await q.select({ id: utilisateur.id, supprimeLe: utilisateur.supprimeLe }).from(utilisateur).where(eq(utilisateur.email, email));
  if (compte === undefined) return null;
  const [secret] = await q.select({ hache: tableMotDePasse.hache }).from(tableMotDePasse).where(eq(tableMotDePasse.utilisateurId, compte.id));
  return { ...compte, hache: secret?.hache ?? null };
}

/**
 * « Compte existant » : il a un mot de passe, ou il a déjà servi (adhésion acceptée, même retirée,
 * ou session). Une invitation ne lui pose jamais de mot de passe. Supprimé : existant aussi.
 */
async function dejaServi(q: Lecteur, compte: Compte, adhesions: readonly Adhesion[]): Promise<boolean> {
  if (compte.hache !== null || compte.supprimeLe !== null || adhesions.some((a) => a.etat === 'accepte')) return true;
  const sessions = await q.select({ id: jetonRenouvellement.id }).from(jetonRenouvellement).where(eq(jetonRenouvellement.utilisateurId, compte.id)).limit(1);
  return sessions.length > 0;
}

/** Ce que le lien vise est-il encore visable ? (Ferme et créateur : fermeSiCreateurGerant.) */
function cibleValable(lien: Lien, compte: Compte | null, adhesions: readonly Adhesion[]): boolean {
  if (lien.sorte === 'remise_a_zero') return compte?.supprimeLe === null && remisePermise(adhesions, lien.fermeId);
  // Retiré après la création du lien : le gérant a changé d'avis, le lien ne le fait pas revenir.
  const ici = adhesions.find((a) => a.fermeId === lien.fermeId);
  return !(ici !== undefined && ici.supprimeLe !== null && ici.supprimeLe.getTime() >= lien.creeLe.getTime());
}

// ── Routes publiques : ouvrir un lien ────────────────────────────────────────────────────────

type Issue =
  | { readonly issue: 'connecte'; readonly utilisateurId: string }
  | { readonly issue: 'lien_invalide' }
  | { readonly issue: 'echec' }
  | { readonly issue: 'bloque'; readonly apresS: number };

export function routesLiens(ctx: Contexte): Hono {
  const { db } = ctx;
  const routes = new Hono();
  const lienInvalide = (c: Context) => c.json({ erreur: 'lien_invalide' }, 410);
  const requeteInvalide = (c: Context) => c.json({ erreur: 'requete_invalide' }, 400);

  routes.post('/liens/voir', async (c) => {
    const tropParIp = await limiteIp(ctx, c, 'mot_de_passe');
    if (tropParIp !== null) return tropParIp;
    const jeton = (await lireCorps(c))?.jeton;
    if (typeof jeton !== 'string') return requeteInvalide(c);
    const [lien] = await db.select().from(lienAcces).where(eq(lienAcces.jetonHache, empreinteJeton(jeton)));
    if (lien === undefined || !enAttente(lien, ctx.maintenant())) return lienInvalide(c);
    const nomFerme = await fermeSiCreateurGerant(db, lien);
    const compte = await lireCompte(db, lien.email);
    const adhesions = compte === null ? [] : await lireAdhesions(db, compte.id);
    if (nomFerme === null || !cibleValable(lien, compte, adhesions)) return lienInvalide(c);
    return c.json({
      sorte: lien.sorte,
      nomFerme,
      email: lien.email,
      role: lien.role,
      compteExistant: compte !== null && (await dejaServi(db, compte, adhesions)),
      expireLe: lien.expireLe.toISOString(),
    });
  });

  routes.post('/liens/accepter', async (c) => {
    const tropParIp = await limiteIp(ctx, c, 'mot_de_passe');
    if (tropParIp !== null) return tropParIp;
    // Adresse, rôle et ferme viennent du lien seul : tout autre champ du corps est ignoré.
    const corps = await lireCorps(c);
    const jeton = corps?.jeton;
    const motDePasse = corps?.motDePasse;
    if (typeof jeton !== 'string' || typeof motDePasse !== 'string') return requeteInvalide(c);
    // Avant toute recherche : la réponse ne dit rien du lien, qui reste utilisable.
    const invalide = validerMotDePasse(motDePasse);
    if (invalide !== null) return c.json({ erreur: invalide }, 400);

    const maintenant = ctx.maintenant();
    const jetonRenouvellementNeuf = tirerJetonRenouvellement();
    const resultat = await transactionVerrouillee(db, (tx, verrous) => accepter(tx, verrous, empreinteJeton(jeton), motDePasse, jetonRenouvellementNeuf, maintenant));
    switch (resultat.issue) {
      case 'lien_invalide':
        return lienInvalide(c);
      case 'echec':
        return c.json({ erreur: 'identifiants_invalides' }, 401);
      case 'bloque':
        c.header('retry-after', String(resultat.apresS));
        return c.json({ erreur: 'trop_de_demandes' }, 429);
      case 'connecte':
        return c.json({
          utilisateurId: resultat.utilisateurId,
          jetonAcces: await emettreJetonAcces(ctx, resultat.utilisateurId, maintenant),
          jetonRenouvellement: jetonRenouvellementNeuf,
        });
    }
  });

  async function accepter(tx: Transaction, verrous: Verrous, jetonHache: string, motDePasse: string, jetonNeuf: string, maintenant: Date): Promise<Issue> {
    const duLien = eq(lienAcces.jetonHache, jetonHache);
    const [vu] = await tx.select({ email: lienAcces.email }).from(lienAcces).where(duLien);
    if (vu === undefined) return { issue: 'lien_invalide' };
    // Même verrou que /auth/mot-de-passe, puis la ligne du lien : la seconde ouverture attend ici,
    // et relit un lien déjà utilisé.
    await verrous.adresse(vu.email);
    const [lien] = await verrous.liens((t) => t.select().from(lienAcces).where(duLien).for('update'));
    if (lien === undefined || !enAttente(lien, maintenant)) return { issue: 'lien_invalide' };
    // Le compte de l'adresse et celui du gérant créateur, d'un coup.
    const creePar = lien.creePar as Id<'Utilisateur'>;
    await verrous.comptes(or(eq(utilisateur.email, lien.email), eq(utilisateur.id, creePar)), 'update');
    await verrous.adhesions(and(eq(membre.fermeId, lien.fermeId as Id<'Ferme'>), eq(membre.utilisateurId, creePar)), 'share');
    if ((await fermeSiCreateurGerant(tx, lien)) === null) return { issue: 'lien_invalide' };
    const compte = await lireCompte(tx, lien.email);
    const adhesions = compte === null ? [] : await verrous.adhesions(eq(membre.utilisateurId, compte.id), 'update');
    if (!cibleValable(lien, compte, adhesions)) return { issue: 'lien_invalide' };

    const issue =
      lien.sorte === 'invitation'
        ? await rejoindre(tx, verrous, lien, compte, adhesions, motDePasse, maintenant)
        : compte === null
          ? ({ issue: 'lien_invalide' } as const)
          : await remettreAZero(tx, lien, compte.id, motDePasse, maintenant);
    if (issue.issue !== 'connecte') return issue;

    await effacerEchecs(tx, lien.email);
    await tx.update(lienAcces).set({ utiliseLe: maintenant }).where(eq(lienAcces.id, lien.id));
    await ouvrirSession(ctx, tx, issue.utilisateurId, jetonNeuf, maintenant);
    return issue;
  }

  /** Invitation : le mot de passe est vérifié (compte existant) ou choisi (compte neuf), puis l'adhésion. */
  async function rejoindre(tx: Transaction, verrous: Verrous, lien: Lien, connu: Compte | null, adhesionsConnues: readonly Adhesion[], motDePasse: string, maintenant: Date): Promise<Issue> {
    const apresS = await attenteApresEchecs(tx, lien.email, maintenant.getTime());
    if (apresS !== null) return { issue: 'bloque', apresS };

    let compte = connu;
    let adhesions = adhesionsConnues;
    if (compte === null) {
      await tx
        .insert(utilisateur)
        .values({ id: ctx.nouvelId<'Utilisateur'>(), email: lien.email, creeLe: maintenant, modifieLe: maintenant })
        .onConflictDoNothing({ target: utilisateur.email });
      // Relu : une invitation par l'ancienne route ou une connexion par code a pu le créer entre-temps.
      await verrous.compteCree(eq(utilisateur.email, lien.email));
      compte = await lireCompte(tx, lien.email);
      if (compte === null) throw new Error('compte introuvable après insertion');
      adhesions = await verrous.adhesions(eq(membre.utilisateurId, compte.id), 'update');
    }

    if (await dejaServi(tx, compte, adhesions)) {
      const verifie = compte.supprimeLe === null && compte.hache !== null ? verifierMotDePasse(motDePasse, compte.hache) : verificationFactice(motDePasse).then(() => false);
      if (!(await verifie)) {
        await noterEchec(ctx, tx, lien.email, maintenant);
        return { issue: 'echec' };
      }
    } else {
      // INSERT seul, jamais d'écrasement : un mot de passe déjà là ferait échouer la transaction.
      await tx.insert(tableMotDePasse).values({ utilisateurId: compte.id, hache: await hacherMotDePasse(motDePasse), creeLe: maintenant, modifieLe: maintenant });
    }

    const ici = adhesions.find((a) => a.fermeId === lien.fermeId);
    // Le compte entre dans une ferme de plus : une session gardée ailleurs (par le gérant d'une autre
    // ferme, par exemple) ne doit pas la lire. Déjà membre actif : rien de neuf à protéger.
    if (ici === undefined || !actif(ici)) await fermerSessions(tx, compte.id, maintenant);
    const adhesion = { role: lien.role, etat: 'accepte', invitePar: lien.creePar as Id<'Utilisateur'>, inviteLe: lien.creeLe, modifieLe: maintenant } as const;
    if (ici === undefined) {
      await tx.insert(membre).values({ id: ctx.nouvelId(), utilisateurId: compte.id, fermeId: lien.fermeId as Id<'Ferme'>, ...adhesion, creeLe: maintenant });
    } else if (!actif(ici)) {
      // T125 : un membre qui revient garde sa date d'adhésion ; il ne doit pas passer pour le créateur.
      await fixerCreateur(tx, lien.fermeId as Id<'Ferme'>, maintenant);
      await tx.update(membre).set({ ...adhesion, supprimeLe: null }).where(eq(membre.id, ici.id));
    }
    return { issue: 'connecte', utilisateurId: compte.id };
  }

  /** Remise à zéro : mot de passe écrit, toutes les sessions du compte fermées. */
  async function remettreAZero(tx: Transaction, lien: Lien, compteId: Id<'Utilisateur'>, motDePasse: string, maintenant: Date): Promise<Issue> {
    const hache = await hacherMotDePasse(motDePasse);
    await tx
      .insert(tableMotDePasse)
      .values({ utilisateurId: compteId, hache, creeLe: maintenant, modifieLe: maintenant })
      .onConflictDoUpdate({ target: tableMotDePasse.utilisateurId, set: { hache, modifieLe: maintenant } });
    await fermerSessions(tx, compteId, maintenant);
    // Un autre lien de remise à zéro oublié ne doit pas changer ce mot de passe à son tour.
    await revoquerLiens(tx, and(remisesEnAttente(lien.email), ne(lienAcces.id, lien.id)), maintenant);
    return { issue: 'connecte', utilisateurId: compteId };
  }

  return routes;
}

// ── Routes du gérant ─────────────────────────────────────────────────────────────────────────

/** Ajoute à `routes` (déjà sous la garde) les accès de la ferme `:id`, réservés au gérant. */
export function ajouterRoutesAcces(routes: Hono<Env>, ctx: Contexte, roleDe: RoleDansFerme): void {
  const { db } = ctx;

  /** Ferme `:id` si l'appelant en est gérant ; sinon la réponse de refus. */
  async function fermeDuGerant(c: Context<Env>): Promise<{ readonly fermeId: Id<'Ferme'> } | { readonly refus: Response }> {
    const droit = await roleDe(c);
    if (droit === null) return { refus: c.json({ erreur: 'ferme_introuvable' }, 404) };
    if (droit.role !== 'gerant') return { refus: c.json({ erreur: 'reserve_au_gerant' }, 403) };
    return { fermeId: droit.fermeId };
  }

  async function creerLien(c: Context<Env>, l: { sorte: SorteLienAcces; fermeId: Id<'Ferme'>; email: string; role: RoleMembre; dureeMs: number }): Promise<Response> {
    const maintenant = ctx.maintenant();
    const t = maintenant.getTime();
    const creePar = c.get('utilisateurId');
    const jeton = tirerJetonLien();
    const id = ctx.nouvelId();
    const expireLe = new Date(t + l.dureeMs);
    const apresS = await transactionVerrouillee(db, async (tx, verrous) => {
      // T125 : le droit relu sous verrou. Un gérant retiré ou rétrogradé au même instant ne laisse pas
      // derrière lui un lien que son retrait n'a pas vu.
      await verrous.comptes(eq(utilisateur.id, creePar), 'key share');
      const [droit] = await verrous.adhesions(and(eq(membre.fermeId, l.fermeId), eq(membre.utilisateurId, creePar)), 'share');
      if (droit === undefined || !actif(droit) || droit.role !== 'gerant') return 'plus_gerant';
      // Limite par gérant, sérialisée : elle ne se contourne pas en parallèle.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`lien:${creePar}`}))`);
      await tx.delete(lienAcces).where(lt(lienAcces.expireLe, new Date(t - CONSERVATION_LIEN_MS)));
      const recents = (
        await tx
          .select({ creeLe: lienAcces.creeLe })
          .from(lienAcces)
          .where(and(eq(lienAcces.creePar, creePar), gt(lienAcces.creeLe, new Date(t - HEURE))))
          .orderBy(asc(lienAcces.creeLe))
      ).map((r) => r.creeLe.getTime());
      const libreA = libreSelonFenetre(recents, LIENS_PAR_HEURE, HEURE, t);
      if (libreA > t) return secondesAvant(libreA, t);
      await tx.insert(lienAcces).values({
        id,
        sorte: l.sorte,
        fermeId: l.fermeId,
        email: l.email,
        role: l.role,
        jetonHache: empreinteJeton(jeton),
        creePar,
        creeLe: maintenant,
        expireLe,
      });
      return null;
    });
    if (apresS === 'plus_gerant') return c.json({ erreur: 'reserve_au_gerant' }, 403);
    if (apresS !== null) {
      c.header('retry-after', String(apresS));
      return c.json({ erreur: 'trop_de_demandes' }, 429);
    }
    // Seule fois où le jeton sort. Même forme que l'adresse ait un compte ou non.
    return c.json({ id, sorte: l.sorte, jeton, email: l.email, role: l.role, expireLe: expireLe.toISOString() }, 201);
  }

  routes.post('/fermes/:id/liens', async (c) => {
    const droit = await fermeDuGerant(c);
    if ('refus' in droit) return droit.refus;
    const corps = await lireCorps(c);
    const role = corps?.role;
    if (!estRole(role)) return c.json({ erreur: 'requete_invalide' }, 400);
    const email = normaliserEmail(corps?.email);
    if (email === null) return c.json({ erreur: 'email_invalide' }, 400);
    return creerLien(c, { sorte: 'invitation', fermeId: droit.fermeId, email, role, dureeMs: DUREE_INVITATION_MS });
  });

  routes.get('/fermes/:id/liens', async (c) => {
    const droit = await fermeDuGerant(c);
    if ('refus' in droit) return droit.refus;
    const liens = await db
      .select({ id: lienAcces.id, sorte: lienAcces.sorte, email: lienAcces.email, role: lienAcces.role, expireLe: lienAcces.expireLe })
      .from(lienAcces)
      .where(and(eq(lienAcces.fermeId, droit.fermeId), isNull(lienAcces.utiliseLe), isNull(lienAcces.revoqueLe), gt(lienAcces.expireLe, ctx.maintenant())))
      .orderBy(asc(lienAcces.creeLe), asc(lienAcces.id));
    return c.json({ liens: liens.map((l) => ({ ...l, expireLe: l.expireLe.toISOString() })) });
  });

  routes.delete('/fermes/:id/liens/:lienId', async (c) => {
    const droit = await fermeDuGerant(c);
    if ('refus' in droit) return droit.refus;
    const lienId = c.req.param('lienId');
    if (!estUuid(lienId)) return c.json({ erreur: 'lien_introuvable' }, 404);
    // Le filtre par ferme est dans les deux requêtes : un lien d'une autre ferme n'existe pas ici.
    const duLien = and(eq(lienAcces.id, lienId), eq(lienAcces.fermeId, droit.fermeId));
    await db.update(lienAcces).set({ revoqueLe: ctx.maintenant() }).where(and(duLien, isNull(lienAcces.utiliseLe), isNull(lienAcces.revoqueLe)));
    const [existe] = await db.select({ id: lienAcces.id }).from(lienAcces).where(duLien);
    return existe === undefined ? c.json({ erreur: 'lien_introuvable' }, 404) : c.body(null, 204);
  });

  routes.get('/fermes/:id/membres', async (c) => {
    const droit = await fermeDuGerant(c);
    if ('refus' in droit) return droit.refus;
    const membres = await db
      .select({ membreId: membre.id, email: utilisateur.email, role: membre.role, utilisateurId: membre.utilisateurId })
      .from(membre)
      .innerJoin(utilisateur, eq(utilisateur.id, membre.utilisateurId))
      .where(and(eq(membre.fermeId, droit.fermeId), eq(membre.etat, 'accepte'), isNull(membre.supprimeLe), isNull(utilisateur.supprimeLe)))
      .orderBy(asc(utilisateur.email));
    const moi = c.get('utilisateurId');
    const createur = await createurDeLaFerme(db, droit.fermeId);
    return c.json({
      membres: membres.map((m) => ({ membreId: m.membreId, email: m.email, role: m.role, moi: m.utilisateurId === moi, createur: m.role === 'gerant' && m.utilisateurId === createur })),
    });
  });

  routes.post('/fermes/:id/membres/:membreId/lien', async (c) => {
    const droit = await fermeDuGerant(c);
    if ('refus' in droit) return droit.refus;
    const introuvable = () => c.json({ erreur: 'membre_introuvable' }, 404);
    const membreId = c.req.param('membreId');
    if (!estUuid(membreId)) return introuvable();
    const [cible] = await db
      .select({ utilisateurId: membre.utilisateurId, email: utilisateur.email, role: membre.role })
      .from(membre)
      .innerJoin(utilisateur, eq(utilisateur.id, membre.utilisateurId))
      .where(and(eq(membre.id, membreId), eq(membre.fermeId, droit.fermeId), eq(membre.etat, 'accepte'), isNull(membre.supprimeLe), isNull(utilisateur.supprimeLe)));
    if (cible === undefined) return introuvable();
    // Soi-même, un gérant, un compte d'une autre ferme : même refus, sans dire lequel.
    if (!remisePermise(await lireAdhesions(db, cible.utilisateurId), droit.fermeId)) {
      return c.json({ erreur: 'remise_a_zero_refusee' }, 403);
    }
    return creerLien(c, { sorte: 'remise_a_zero', fermeId: droit.fermeId, email: cible.email, role: cible.role, dureeMs: DUREE_REMISE_A_ZERO_MS });
  });
}
