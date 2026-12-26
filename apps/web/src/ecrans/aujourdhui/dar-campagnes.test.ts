/**
 * T161 (relecture) — pérenne sans planche à deux campagnes : un traitement noté sur la campagne 2026
 * le 28/12 interdit encore la récolte du 3/01, notée sur la campagne 2027 (même plantation).
 */
import { describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { alerteRecolte, lireTraitements } from './dar.ts';

const id = (n: number) => `0192f0c1-6163-7000-8000-${n.toString(16).padStart(12, '0')}`;
const [FERME, UTILISATEUR, PLANTATION, AUTRE, C2026, C2027, C_AUTRE] = [1, 2, 3, 4, 5, 6, 7].map(id) as [string, string, string, string, string, string, string];

describe('délai avant récolte entre deux campagnes d’une même plantation', () => {
  it('bloque la campagne suivante et la plantation, pas une autre plantation', async () => {
    const base = creerBaseMemoire(SCHEMA_LOCAL);
    await base.writeTransaction(async (tx) => {
      for (const [cid, plantation, annee] of [[C2026, PLANTATION, 2026], [C2027, PLANTATION, 2027], [C_AUTRE, AUTRE, 2027]] as const) {
        await tx.execute('INSERT INTO campagne (id, ferme_id, plantation_id, annee) VALUES (?, ?, ?, ?)', [cid, FERME, plantation, annee]);
      }
      await tx.execute(
        `INSERT INTO evenement (id, ferme_id, type, date, horodatage, campagne_id, emplacement_ids, detail) VALUES (?, ?, 'traitement', '2026-12-28', '2026-12-28T07:00:00.000Z', ?, '[]', ?)`,
        [id(8), FERME, C2026, JSON.stringify({ produitPhytoId: id(9), recolteAutoriseeLe: '2027-01-10' })],
      );
    });
    const porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
    const t = await lireTraitements(porte, FERME, '2027-01-03');
    expect(alerteRecolte(t, [], '2027-01-03', C2027)).toContain('Récolte interdite jusqu’au 10/01');
    expect(alerteRecolte(t, [], '2027-01-03', PLANTATION)).toContain('10/01');
    expect(alerteRecolte(t, [], '2027-01-03', C_AUTRE)).toBeNull();
    base.fermer();
  });
});
