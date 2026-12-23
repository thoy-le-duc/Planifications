/**
 * Ce que partagent les connexions par mot de passe (routes.ts, T94) et par lien d'accès (liens.ts,
 * T124) : mêmes compteurs d'essais, même ouverture de session.
 */
import type { Id } from '@planif/core';
import { jetonRenouvellement } from '@planif/db';
import { echecMotDePasse } from '@planif/db/securite';
import { and, asc, eq, gt, isNull, lte } from 'drizzle-orm';
import type { Context } from 'hono';
import type { Contexte } from '../dependances.ts';
import { libreSelonFenetre, secondesAvant } from '../limites.ts';
import type { Transaction } from '../verrous.ts';
import { adresseClient, enregistrerDemandeIp, type ActionLimitee } from './limite-ip.ts';
import { hacherMotDePasse, verifierMotDePasse } from './mot-de-passe.ts';
import { empreinteJeton } from './secrets.ts';

const JOUR = 24 * 60 * 60_000;

/**
 * Jeton de renouvellement : glissant sur 90 jours (au moins 30 jours hors ligne, exigence T09),
 * plafonné à 365 jours après la connexion : un code par an au plus, et jamais 400 jours.
 */
export const DUREE_RENOUVELLEMENT_MS = 90 * JOUR;
/**
 * Force brute par adresse sur /auth/mot-de-passe (T94, règle 4) et sur l'acceptation d'une
 * invitation (T124) : à ce nombre d'échecs sur 24 h glissantes, l'adresse est bloquée (même avec
 * le bon mot de passe) jusqu'à ce que le plus ancien sorte de la fenêtre.
 */
export const ECHECS_MOT_DE_PASSE_PAR_JOUR = 10;

/**
 * Empreinte de référence, calculée une fois : quand aucune empreinte n'est à vérifier (compte
 * supprimé, compte sans mot de passe hors fenêtre), on en vérifie quand même une, pour que la
 * durée de la réponse ne dise pas si le compte existe.
 */
let empreinteFactice: Promise<string> | undefined;
export function verificationFactice(motDePasse: string): Promise<boolean> {
  empreinteFactice ??= hacherMotDePasse('empreinte-de-reference-sans-compte');
  return empreinteFactice.then((h) => verifierMotDePasse(motDePasse, h));
}

/** 429 si l'adresse IP du client a atteint sa limite ; null sinon (demande enregistrée). */
export async function limiteIp(ctx: Contexte, c: Context, action: ActionLimitee): Promise<Response | null> {
  const ip = adresseClient(c, ctx.proxyDeConfiance);
  if (ip === null) return null;
  const apresS = await enregistrerDemandeIp(ctx, action, ip);
  if (apresS === null) return null;
  c.header('retry-after', String(apresS));
  return c.json({ erreur: 'trop_de_demandes' }, 429);
}

/** Secondes à attendre si l'adresse est bloquée par ses échecs, sinon null. Sous le verrou de l'adresse. */
export async function attenteApresEchecs(tx: Transaction, email: string, t: number): Promise<number | null> {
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
  return libreA > t ? secondesAvant(libreA, t) : null;
}

export async function noterEchec(ctx: Contexte, tx: Transaction, email: string, maintenant: Date): Promise<void> {
  await tx.insert(echecMotDePasse).values({ id: ctx.nouvelId(), email, creeLe: maintenant });
}

/** Un succès remet le compteur de l'adresse à zéro. */
export async function effacerEchecs(tx: Transaction, email: string): Promise<void> {
  await tx.delete(echecMotDePasse).where(eq(echecMotDePasse.email, email));
}

/** Premier jeton d'une nouvelle famille (la connexion) : famille_id = son propre id. */
export async function ouvrirSession(ctx: Contexte, tx: Transaction, utilisateurId: string, jeton: string, maintenant: Date): Promise<void> {
  const id = ctx.nouvelId();
  await tx.insert(jetonRenouvellement).values({
    id,
    utilisateurId: utilisateurId as typeof jetonRenouvellement.$inferInsert.utilisateurId,
    jetonHache: empreinteJeton(jeton),
    expireLe: new Date(maintenant.getTime() + DUREE_RENOUVELLEMENT_MS),
    creeLe: maintenant,
    familleId: id,
    connexionLe: maintenant,
  });
}

/**
 * Ferme toutes les sessions du compte, tenu FOR UPDATE (verrous.comptes) : un renouvellement en
 * cours est terminé (son jeton est révoqué ici) ou attend (il relira un jeton révoqué).
 */
export async function fermerSessions(tx: Transaction, compteId: Id<'Utilisateur'>, maintenant: Date): Promise<void> {
  await tx
    .update(jetonRenouvellement)
    .set({ revoqueLe: maintenant })
    .where(and(eq(jetonRenouvellement.utilisateurId, compteId), isNull(jetonRenouvellement.revoqueLe)));
}
