/**
 * Créateur de la ferme (T125) : protégé des autres gérants, il transmet ce statut s'il part.
 * Contrat : ./test/contrat-membres.ts. Table : securite.ferme_createur.
 */
import type { Id } from '@planif/core';
import { membre } from '@planif/db';
import { fermeCreateur } from '@planif/db/securite';
import { and, asc, eq } from 'drizzle-orm';
import type { Transaction } from '../verrous.ts';

/** Compte créateur : celui enregistré, sinon l'auteur de la plus ancienne adhésion de gérant. */
export async function createurDeLaFerme(q: Pick<Transaction, 'select'>, fermeId: Id<'Ferme'>): Promise<string | null> {
  const [enregistre] = await q.select({ id: fermeCreateur.utilisateurId }).from(fermeCreateur).where(eq(fermeCreateur.fermeId, fermeId));
  if (enregistre !== undefined) return enregistre.id;
  const [ancien] = await q
    .select({ id: membre.utilisateurId })
    .from(membre)
    .where(and(eq(membre.fermeId, fermeId), eq(membre.role, 'gerant')))
    .orderBy(asc(membre.creeLe), asc(membre.id))
    .limit(1);
  return ancien?.id ?? null;
}

/**
 * Enregistre le créateur avant tout changement de rôle ou retour d'un membre, qui fausserait la règle
 * de la plus ancienne adhésion. Sans effet s'il l'est déjà.
 */
export async function fixerCreateur(tx: Transaction, fermeId: Id<'Ferme'>, maintenant: Date): Promise<void> {
  const createur = await createurDeLaFerme(tx, fermeId);
  if (createur !== null) await tx.insert(fermeCreateur).values({ fermeId, utilisateurId: createur, modifieLe: maintenant }).onConflictDoNothing();
}

/** Le statut passe à un autre gérant. */
export async function transmettreCreation(tx: Transaction, fermeId: Id<'Ferme'>, utilisateurId: string, maintenant: Date): Promise<void> {
  await tx
    .insert(fermeCreateur)
    .values({ fermeId, utilisateurId, modifieLe: maintenant })
    .onConflictDoUpdate({ target: fermeCreateur.fermeId, set: { utilisateurId, modifieLe: maintenant } });
}
