/**
 * Routes de connexion : adresse et mot de passe (T94), code à 6 chiffres par e-mail (Q9), jetons,
 * JWKS. Contrats : auth.integration.test.ts, mot-de-passe.integration.test.ts.
 */
import { utilisateur, codeConnexion, jetonRenouvellement, membre } from '@planif/db';
import { echecMotDePasse, motDePasse as tableMotDePasse } from '@planif/db/securite';
import { and, asc, desc, eq, gt, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import type { Contexte } from '../dependances.ts';
import { emailPiege, lireCorps, normaliserEmail } from '../http.ts';
import { libreSelonFenetre, secondesAvant } from '../limites.ts';
import { jwksPublic } from './cles.ts';
import { messageCode } from './courriel.ts';
import { adresseClient, enregistrerDemandeIp, type ActionLimitee } from './limite-ip.ts';
import { emettreJetonAcces } from './jetons.ts';
import { hacherMotDePasse, validerMotDePasse, verifierMotDePasse } from './mot-de-passe.ts';
import { codeCorrespond, empreinteCode, empreinteJeton, tirerCode, tirerJetonRenouvellement } from './secrets.ts';

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;

/** Un code vaut 10 minutes, 5 tentatives, une seule fois. */
export const DUREE_CODE_MS = 10 * MINUTE;
export const TENTATIVES_MAX = 5;
/** Au plus un envoi par minute, cinq par heure et dix par 24 h glissantes pour une même adresse. */
export const INTERVALLE_ENVOI_MS = MINUTE;
export const ENVOIS_PAR_HEURE = 5;
export const ENVOIS_PAR_JOUR = 10;
/**
 * Force brute par adresse : à partir de ECHECS_PAR_JOUR échecs sur 24 h glissantes, tous codes
 * confondus, toute vérification échoue (même réponse), jusqu'à ce que les échecs sortent de la
 * fenêtre.
 */
export const ECHECS_PAR_JOUR = 10;
/**
 * Jeton de renouvellement : glissant sur 90 jours (au moins 30 jours hors ligne, exigence T09),
 * plafonné à 365 jours après la connexion : un code par an au plus, et jamais 400 jours.
 */
export const DUREE_RENOUVELLEMENT_MS = 90 * JOUR;
export const DUREE_MAX_SESSION_MS = 365 * JOUR;
/**
 * Rotation (T09b), règle « successeur jamais utilisé » : un jeton déjà utilisé reste acceptable
 * REJEU_MAX_MS après son premier usage tant qu'aucun de ses successeurs (jetons émis en le
 * présentant) n'a servi : c'est une réponse perdue au champ. Sinon c'est un rejeu (vol, copie) :
 * toute sa famille est révoquée.
 */
export const REJEU_MAX_MS = 7 * JOUR;
/** Jetons expirés ou révoqués depuis plus longtemps : effacés à chaque renouvellement. */
export const PURGE_JETONS_MS = 90 * JOUR;

/**
 * Premier mot de passe d'un compte existant sans mot de passe (T94, règle 5) : permis tant que
 * ctx.maintenant() <= FIN_PREMIER_MOT_DE_PASSE (borne comprise), refusé ensuite.
 */
export const FIN_PREMIER_MOT_DE_PASSE = new Date('2027-01-31T23:59:59.000Z');
/**
 * Force brute par adresse sur /auth/mot-de-passe (T94, règle 4) : à ce nombre d'échecs sur 24 h
 * glissantes, l'adresse est bloquée (même avec le bon mot de passe) jusqu'à ce que le plus ancien
 * sorte de la fenêtre.
 */
export const ECHECS_MOT_DE_PASSE_PAR_JOUR = 10;

type Refus = { readonly erreur: 'trop_de_demandes'; readonly apresS: number } | null;

/**
 * Issue d'une tentative par mot de passe : session ouverte, échec compté (401), ou adresse
 * bloquée (429, rien d'enregistré).
 */
type IssueMotDePasse =
  | { readonly issue: 'connecte'; readonly utilisateurId: string }
  | { readonly issue: 'echec' }
  | { readonly issue: 'bloque'; readonly apresS: number };

/**
 * Empreinte de référence, calculée une fois : quand aucune empreinte n'est à vérifier (compte
 * supprimé, compte sans mot de passe hors fenêtre), on en vérifie quand même une, pour que la
 * durée de la réponse ne dise pas si le compte existe.
 */
let empreinteFactice: Promise<string> | undefined;
function verificationFactice(motDePasse: string): Promise<boolean> {
  empreinteFactice ??= hacherMotDePasse('empreinte-de-reference-sans-compte');
  return empreinteFactice.then((h) => verifierMotDePasse(motDePasse, h));
}

export function routesAuth(ctx: Contexte): Hono {
  const { db } = ctx;
  const routes = new Hono();

  routes.get('/.well-known/jwks.json', async (c) => {
    c.header('cache-control', 'public, max-age=300');
    return c.json(await jwksPublic(ctx.cles));
  });

  /** 429 si l'adresse IP du client a atteint sa limite ; null sinon (demande enregistrée). */
  async function limiteIp(c: Context, action: ActionLimitee): Promise<Response | null> {
    const ip = adresseClient(c, ctx.proxyDeConfiance);
    if (ip === null) return null;
    const apresS = await enregistrerDemandeIp(ctx, action, ip);
    if (apresS === null) return null;
    c.header('retry-after', String(apresS));
    return c.json({ erreur: 'trop_de_demandes' }, 429);
  }

  routes.post('/auth/code', async (c) => {
    // Sans relais (T94, règle 6) : aucun code écrit, puisqu'il ne partirait pas.
    const { expediteur } = ctx;
    if (expediteur === undefined) return c.json({ erreur: 'courriel_indisponible' }, 503);
    const tropParIp = await limiteIp(c, 'code');
    if (tropParIp !== null) return tropParIp;
    const email = normaliserEmail((await lireCorps(c))?.email);
    if (email === null) return c.json({ erreur: 'email_invalide' }, 400);

    const code = tirerCode();
    const maintenant = ctx.maintenant();
    const refus: Refus = await db.transaction(async (tx) => {
      // Sérialise les demandes d'une même adresse : la limite ne se contourne pas en parallèle.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`code:${email}`}))`);
      const t = maintenant.getTime();
      const recents = (
        await tx
          .select({ creeLe: codeConnexion.creeLe })
          .from(codeConnexion)
          .where(and(eq(codeConnexion.email, email), gt(codeConnexion.creeLe, new Date(t - JOUR))))
          .orderBy(asc(codeConnexion.creeLe))
      ).map((l) => l.creeLe.getTime());
      const libreA = Math.max(
        libreSelonFenetre(recents, 1, INTERVALLE_ENVOI_MS, t),
        libreSelonFenetre(recents, ENVOIS_PAR_HEURE, 60 * MINUTE, t),
        libreSelonFenetre(recents, ENVOIS_PAR_JOUR, JOUR, t),
      );
      if (libreA > t) {
        return { erreur: 'trop_de_demandes', apresS: secondesAvant(libreA, t) };
      }
      await tx.insert(codeConnexion).values({
        id: ctx.nouvelId(),
        email,
        codeHache: empreinteCode(code),
        expireLe: new Date(maintenant.getTime() + DUREE_CODE_MS),
        creeLe: maintenant,
      });
      return null;
    });
    if (refus !== null) {
      c.header('retry-after', String(refus.apresS));
      return c.json({ erreur: refus.erreur }, 429);
    }

    // Même message que le compte existe ou non : rien n'est révélé.
    await expediteur.envoyer(messageCode(email, code));
    return c.json({ ok: true }, 202);
  });

  routes.post('/auth/verifier', async (c) => {
    // Avant toute lecture du code : une vérification refusée ici ne compte pas de tentative.
    const tropParIp = await limiteIp(c, 'verifier');
    if (tropParIp !== null) return tropParIp;
    const corps = await lireCorps(c);
    // Séparateur ou caractère de contrôle : jamais une adresse que /auth/code aurait acceptée.
    if (emailPiege(corps?.email)) return c.json({ erreur: 'requete_invalide' }, 400);
    const email = normaliserEmail(corps?.email);
    const code = corps?.code;
    const refuse = () => c.json({ erreur: 'code_invalide' }, 401);
    if (email === null || typeof code !== 'string') return refuse();

    const maintenant = ctx.maintenant();
    const jetonRenouvellementNeuf = tirerJetonRenouvellement();
    const utilisateurId = await db.transaction(async (tx) => {
      // Seul le dernier code demandé pour cette adresse compte ; verrouillé pour que deux
      // vérifications simultanées ne dépassent pas la limite de tentatives.
      const [ligne] = await tx
        .select()
        .from(codeConnexion)
        .where(eq(codeConnexion.email, email))
        .orderBy(desc(codeConnexion.creeLe), desc(codeConnexion.id))
        .limit(1)
        .for('update');
      if (ligne === undefined) return null;
      if (ligne.utiliseLe !== null) return null; // déjà utilisé

      // Force brute par adresse. Les échecs sont les tentatives des codes de l'adresse créés dans
      // les 24 h : un échec suit toujours la création de son code, et un échec sur un code créé
      // plus tôt visait un code expiré (10 minutes), sans chance d'aboutir.
      const [echecs] = await tx
        .select({ n: sql<number>`coalesce(sum(${codeConnexion.tentatives}), 0)::int` })
        .from(codeConnexion)
        .where(and(eq(codeConnexion.email, email), gt(codeConnexion.creeLe, new Date(maintenant.getTime() - JOUR))));
      const bloque = (echecs?.n ?? 0) >= ECHECS_PAR_JOUR;

      const valable =
        !bloque && ligne.expireLe.getTime() > maintenant.getTime() && ligne.tentatives < TENTATIVES_MAX;
      if (!valable || !codeCorrespond(code, ligne.codeHache)) {
        // Chaque échec compte une tentative.
        await tx
          .update(codeConnexion)
          .set({ tentatives: sql`${codeConnexion.tentatives} + 1` })
          .where(eq(codeConnexion.id, ligne.id));
        return null;
      }
      await tx.update(codeConnexion).set({ utiliseLe: maintenant }).where(eq(codeConnexion.id, ligne.id));

      // Compte créé à la première connexion.
      await tx
        .insert(utilisateur)
        .values({ id: ctx.nouvelId<'Utilisateur'>(), email, creeLe: maintenant, modifieLe: maintenant })
        .onConflictDoNothing({ target: utilisateur.email });
      const [compte] = await tx
        .select({ id: utilisateur.id, supprimeLe: utilisateur.supprimeLe })
        .from(utilisateur)
        .where(eq(utilisateur.email, email));
      if (compte === undefined) return null;
      if (compte.supprimeLe !== null) return null; // compte supprimé

      // Une connexion réussie vaut acceptation des invitations en attente, faites avant elle.
      await tx
        .update(membre)
        .set({ etat: 'accepte', modifieLe: maintenant })
        .where(
          and(
            eq(membre.utilisateurId, compte.id),
            eq(membre.etat, 'invite'),
            isNull(membre.supprimeLe),
            lte(membre.inviteLe, maintenant),
          ),
        );

      // Dans la même transaction : un code n'est consommé que si la session est bien créée.
      // Premier jeton d'une nouvelle famille (la connexion) : famille_id = son propre id.
      const idJeton = ctx.nouvelId();
      await tx.insert(jetonRenouvellement).values({
        id: idJeton,
        utilisateurId: compte.id,
        jetonHache: empreinteJeton(jetonRenouvellementNeuf),
        expireLe: new Date(maintenant.getTime() + DUREE_RENOUVELLEMENT_MS),
        creeLe: maintenant,
        familleId: idJeton,
        connexionLe: maintenant,
      });
      return compte.id;
    });
    if (utilisateurId === null) return refuse();

    return c.json({
      utilisateurId,
      jetonAcces: await emettreJetonAcces(ctx, utilisateurId, maintenant),
      jetonRenouvellement: jetonRenouvellementNeuf,
    });
  });

  /**
   * Connexion par adresse et mot de passe (T94). Trois cas : compte avec mot de passe (connexion
   * ou échec), adresse inconnue (compte créé avec ce mot de passe : inscription directe), compte
   * sans mot de passe (il le choisit jusqu'à FIN_PREMIER_MOT_DE_PASSE). Seul un compte qui avait
   * déjà un mot de passe accepte les invitations en attente (règle 7) : une inscription directe ou
   * un premier mot de passe pourraient venir de quelqu'un qui connaît seulement l'adresse.
   */
  routes.post('/auth/mot-de-passe', async (c) => {
    // Avant toute lecture du corps : un essai refusé ici ne coûte rien au serveur.
    const tropParIp = await limiteIp(c, 'mot_de_passe');
    if (tropParIp !== null) return tropParIp;
    const corps = await lireCorps(c);
    if (corps === null || emailPiege(corps.email)) return c.json({ erreur: 'requete_invalide' }, 400);
    const email = normaliserEmail(corps.email);
    if (email === null) return c.json({ erreur: 'email_invalide' }, 400);
    const motDePasse = corps.motDePasse;
    if (typeof motDePasse !== 'string') return c.json({ erreur: 'requete_invalide' }, 400);
    // Longueur vérifiée avant toute recherche de compte : jamais comptée comme un échec.
    const invalide = validerMotDePasse(motDePasse);
    if (invalide !== null) return c.json({ erreur: invalide }, 400);

    const maintenant = ctx.maintenant();
    const t = maintenant.getTime();
    const jetonRenouvellementNeuf = tirerJetonRenouvellement();
    const resultat: IssueMotDePasse = await db.transaction(async (tx) => {
      // Sérialise les tentatives d'une même adresse : la limite d'échecs ne se contourne pas en
      // parallèle, et deux inscriptions simultanées ne font qu'un compte.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`mot_de_passe:${email}`}))`);
      // Donnée personnelle : aucun échec gardé au-delà de 24 h, toutes adresses confondues.
      await tx.delete(echecMotDePasse).where(lte(echecMotDePasse.creeLe, new Date(t - JOUR)));
      const recents = (
        await tx
          .select({ creeLe: echecMotDePasse.creeLe })
          .from(echecMotDePasse)
          .where(and(eq(echecMotDePasse.email, email), gt(echecMotDePasse.creeLe, new Date(t - JOUR))))
          .orderBy(asc(echecMotDePasse.creeLe))
      ).map((l) => l.creeLe.getTime());
      const libreA = libreSelonFenetre(recents, ECHECS_MOT_DE_PASSE_PAR_JOUR, JOUR, t);
      // Bloquée : même réponse que le compte existe ou non, et rien d'enregistré (un refus ne
      // prolonge pas le blocage).
      if (libreA > t) return { issue: 'bloque', apresS: secondesAvant(libreA, t) };

      const lireCompte = async () =>
        (
          await tx
            .select({ id: utilisateur.id, supprimeLe: utilisateur.supprimeLe, hache: tableMotDePasse.hache })
            .from(utilisateur)
            .leftJoin(tableMotDePasse, eq(tableMotDePasse.utilisateurId, utilisateur.id))
            .where(eq(utilisateur.email, email))
        )[0];

      let compte = await lireCompte();
      let accepterInvitations = false;
      let reussi = false;
      if (compte === undefined) {
        // Adresse inconnue : inscription directe. Une invitation concurrente (sans ce verrou) a pu
        // créer le compte entre-temps : il est alors relu et traité comme un compte existant.
        const [cree] = await tx
          .insert(utilisateur)
          .values({ id: ctx.nouvelId<'Utilisateur'>(), email, creeLe: maintenant, modifieLe: maintenant })
          .onConflictDoNothing({ target: utilisateur.email })
          .returning({ id: utilisateur.id });
        if (cree !== undefined) {
          await tx.insert(tableMotDePasse).values({
            utilisateurId: cree.id,
            hache: await hacherMotDePasse(motDePasse),
            creeLe: maintenant,
            modifieLe: maintenant,
          });
          compte = { id: cree.id, supprimeLe: null, hache: null };
          reussi = true;
        } else {
          compte = await lireCompte();
        }
      }
      if (!reussi && compte !== undefined) {
        if (compte.supprimeLe !== null) {
          await verificationFactice(motDePasse);
        } else if (compte.hache !== null) {
          reussi = await verifierMotDePasse(motDePasse, compte.hache);
          accepterInvitations = reussi;
        } else if (t <= FIN_PREMIER_MOT_DE_PASSE.getTime()) {
          // Premier mot de passe d'un compte d'avant T94 : il garde tout (id, fermes, sessions).
          // Jamais d'écrasement : seulement s'il n'y a pas encore de mot de passe.
          const poses = await tx
            .insert(tableMotDePasse)
            .values({ utilisateurId: compte.id, hache: await hacherMotDePasse(motDePasse), creeLe: maintenant, modifieLe: maintenant })
            .onConflictDoNothing({ target: tableMotDePasse.utilisateurId })
            .returning({ id: tableMotDePasse.utilisateurId });
          reussi = poses.length === 1;
        } else {
          await verificationFactice(motDePasse);
        }
      }
      if (!reussi || compte === undefined) {
        await tx.insert(echecMotDePasse).values({ id: ctx.nouvelId(), email, creeLe: maintenant });
        return { issue: 'echec' };
      }

      // Un succès remet le compteur de l'adresse à zéro.
      await tx.delete(echecMotDePasse).where(eq(echecMotDePasse.email, email));
      if (accepterInvitations) {
        await tx
          .update(membre)
          .set({ etat: 'accepte', modifieLe: maintenant })
          .where(
            and(
              eq(membre.utilisateurId, compte.id),
              eq(membre.etat, 'invite'),
              isNull(membre.supprimeLe),
              lte(membre.inviteLe, maintenant),
            ),
          );
      }
      // Premier jeton d'une nouvelle famille (la connexion) : famille_id = son propre id.
      const idJeton = ctx.nouvelId();
      await tx.insert(jetonRenouvellement).values({
        id: idJeton,
        utilisateurId: compte.id,
        jetonHache: empreinteJeton(jetonRenouvellementNeuf),
        expireLe: new Date(t + DUREE_RENOUVELLEMENT_MS),
        creeLe: maintenant,
        familleId: idJeton,
        connexionLe: maintenant,
      });
      return { issue: 'connecte', utilisateurId: compte.id };
    });

    if (resultat.issue === 'bloque') {
      c.header('retry-after', String(resultat.apresS));
      return c.json({ erreur: 'trop_de_demandes' }, 429);
    }
    if (resultat.issue === 'echec') return c.json({ erreur: 'identifiants_invalides' }, 401);
    return c.json({
      utilisateurId: resultat.utilisateurId,
      jetonAcces: await emettreJetonAcces(ctx, resultat.utilisateurId, maintenant),
      jetonRenouvellement: jetonRenouvellementNeuf,
    });
  });

  type Executeur = Pick<typeof db, 'update' | 'execute'>;

  /** Révoque toute la famille (même connexion) : `famille_id`, ou l'id pour une ligne écrite hors API. */
  async function revoquerFamille(executeur: Executeur, famille: string, maintenant: Date): Promise<void> {
    await executeur
      .update(jetonRenouvellement)
      .set({ revoqueLe: maintenant })
      .where(
        and(
          or(eq(jetonRenouvellement.familleId, famille), eq(jetonRenouvellement.id, famille)),
          isNull(jetonRenouvellement.revoqueLe),
        ),
      );
  }

  /**
   * Verrou de famille, jusqu'à la fin de la transaction : vérification et émission d'un jeton
   * d'une part, révocation (rejeu, déconnexion) d'autre part, passent l'une après l'autre. Sans
   * lui, un renouvellement concurrent d'un rejeu pourrait émettre un jeton que la révocation ne
   * voit pas.
   */
  async function verrouillerFamille(executeur: Executeur, famille: string): Promise<void> {
    await executeur.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`famille:${famille}`}))`);
  }

  /** Ligne d'un jeton présenté, relue sous le verrou de famille. */
  async function lireJeton(executeur: Pick<typeof db, 'select'>, empreinte: string) {
    const [ligne] = await executeur
      .select({
        id: jetonRenouvellement.id,
        utilisateurId: jetonRenouvellement.utilisateurId,
        expireLe: jetonRenouvellement.expireLe,
        revoqueLe: jetonRenouvellement.revoqueLe,
        remplaceLe: jetonRenouvellement.remplaceLe,
        creeLe: jetonRenouvellement.creeLe,
        familleId: jetonRenouvellement.familleId,
        connexionLe: jetonRenouvellement.connexionLe,
        utiliseLe: jetonRenouvellement.utiliseLe,
        supprimeLe: utilisateur.supprimeLe,
      })
      .from(jetonRenouvellement)
      .innerJoin(utilisateur, eq(utilisateur.id, jetonRenouvellement.utilisateurId))
      .where(eq(jetonRenouvellement.jetonHache, empreinte))
      .limit(1);
    return ligne;
  }

  // Ne demande PAS de jeton d'accès valide : c'est ce qui permet aux écritures faites hors
  // ligne de partir au retour du réseau, même après expiration du jeton d'accès.
  routes.post('/auth/renouveler', async (c) => {
    const jeton = (await lireCorps(c))?.jetonRenouvellement;
    const refuse = () => c.json({ erreur: 'jeton_invalide' }, 401);
    if (typeof jeton !== 'string' || jeton === '') return refuse();

    const maintenant = ctx.maintenant();
    const t = maintenant.getTime();
    const empreinte = empreinteJeton(jeton);
    const jetonNeuf = tirerJetonRenouvellement();
    const utilisateurId = await db.transaction(async (tx) => {
      const premiere = await lireJeton(tx, empreinte);
      if (premiere === undefined) return null;
      const famille = premiere.familleId ?? premiere.id;
      await verrouillerFamille(tx, famille);
      // Relue sous le verrou : un rejeu ou une déconnexion a pu révoquer la famille entre-temps.
      const ligne = await lireJeton(tx, empreinte);
      if (ligne === undefined) return null;
      // Famille révoquée (rejeu, déconnexion), ou utilisateur supprimé, ou jeton expiré : refus.
      if (ligne.revoqueLe !== null || ligne.supprimeLe !== null || ligne.expireLe.getTime() <= t) return null;
      // Jeton remplacé (réponse perdue, puis ancien jeton présenté de nouveau) : personne ne
      // présente un jeton perdu. Le présenter prouve deux détenteurs (le téléphone et un voleur
      // qui a rejoué l'ancien) : on ne sait pas lequel est légitime, toute la famille tombe.
      if (ligne.remplaceLe !== null) {
        await revoquerFamille(tx, famille, maintenant);
        return null;
      }

      if (ligne.utiliseLe === null) {
        await tx.update(jetonRenouvellement).set({ utiliseLe: maintenant }).where(eq(jetonRenouvellement.id, ligne.id));
      } else {
        const enfants = await tx
          .select({ utiliseLe: jetonRenouvellement.utiliseLe })
          .from(jetonRenouvellement)
          .where(eq(jetonRenouvellement.parentId, ligne.id));
        const successeurUtilise = enfants.some((e) => e.utiliseLe !== null);
        if (enfants.length === 0 || successeurUtilise || t - ligne.utiliseLe.getTime() > REJEU_MAX_MS) {
          // Rejeu d'un jeton dont le successeur a servi, ou trop ancien, ou sans aucun successeur
          // connu (session d'avant 0011, successeur disparu) : volé, ou copié sur un autre
          // téléphone. On ne sait pas lequel est légitime : toute la session tombe, l'utilisateur
          // se reconnecte par code.
          await revoquerFamille(tx, famille, maintenant);
          return null;
        }
        // Réponse perdue : les successeurs jamais utilisés sont remplacés par le jeton neuf.
        await tx
          .update(jetonRenouvellement)
          .set({ remplaceLe: maintenant })
          .where(and(eq(jetonRenouvellement.parentId, ligne.id), isNull(jetonRenouvellement.remplaceLe)));
      }

      // Jeton neuf de la même famille ; échéance glissante, plafonnée à 365 jours après la connexion.
      const connexionLe = ligne.connexionLe ?? ligne.creeLe;
      await tx.insert(jetonRenouvellement).values({
        id: ctx.nouvelId(),
        utilisateurId: ligne.utilisateurId,
        jetonHache: empreinteJeton(jetonNeuf),
        expireLe: new Date(Math.min(t + DUREE_RENOUVELLEMENT_MS, connexionLe.getTime() + DUREE_MAX_SESSION_MS)),
        creeLe: maintenant,
        familleId: famille,
        connexionLe,
        parentId: ligne.id,
      });
      return ligne.utilisateurId;
    });
    if (utilisateurId === null) return refuse();

    // Purge, tous comptes confondus : rien ne reste plus de 90 jours après expiration ou révocation.
    const limite = new Date(t - PURGE_JETONS_MS);
    await db
      .delete(jetonRenouvellement)
      .where(or(lt(jetonRenouvellement.expireLe, limite), lt(jetonRenouvellement.revoqueLe, limite)));

    return c.json({
      jetonAcces: await emettreJetonAcces(ctx, utilisateurId, maintenant),
      jetonRenouvellement: jetonNeuf,
    });
  });

  // Déconnexion : sans jeton d'accès (il a pu expirer). Révoque toute la famille du jeton
  // présenté, même remplacé ; un jeton d'accès déjà émis reste valable jusqu'à son exp (1 h au plus).
  routes.post('/auth/deconnexion', async (c) => {
    const jeton = (await lireCorps(c))?.jetonRenouvellement;
    if (typeof jeton !== 'string' || jeton === '') return c.json({ erreur: 'requete_invalide' }, 400);

    const maintenant = ctx.maintenant();
    const empreinte = empreinteJeton(jeton);
    await db.transaction(async (tx) => {
      const [ligne] = await tx
        .select({
          id: jetonRenouvellement.id,
          familleId: jetonRenouvellement.familleId,
          revoqueLe: jetonRenouvellement.revoqueLe,
          expireLe: jetonRenouvellement.expireLe,
        })
        .from(jetonRenouvellement)
        .where(eq(jetonRenouvellement.jetonHache, empreinte))
        .limit(1);
      // Inconnu, déjà révoqué ou expiré : même réponse, rien ne change (rejouer est sans risque).
      if (ligne?.revoqueLe === null && ligne.expireLe.getTime() > maintenant.getTime()) {
        const famille = ligne.familleId ?? ligne.id;
        // Sous le verrou : un renouvellement en cours ne rend pas un jeton que la révocation ignore.
        await verrouillerFamille(tx, famille);
        await revoquerFamille(tx, famille, maintenant);
      }
    });
    return c.body(null, 204);
  });

  return routes;
}
