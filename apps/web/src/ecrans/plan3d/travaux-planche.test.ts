/**
 * T148 — pour chaque planche, la sorte de travail à faire et s'il est fait (la suite, T194, y posera
 * paniers et outils). Mêmes tâches et même ordre que l'écran « Aujourd'hui ».
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEMA_LOCAL, creerPorte } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { calculerJournee, lireJournee, type TacheJour } from '../aujourdhui/calculs.ts';
import { cleTravail, ecrireFermeDuJour, EMPLACEMENT, FERME, SERIE, UTILISATEUR } from '../aujourdhui/test/ferme-du-jour.ts';
import { tachesDeLaPlanche, travauxParPlanche } from './travaux-planche.ts';

const AUJOURDHUI = '2026-07-15';
let base: BaseMemoire;
let taches: readonly TacheJour[];

beforeAll(async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI, { travaux: true });
  const porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  taches = calculerJournee(await lireJournee(porte, FERME, AUJOURDHUI, new Date(`${AUJOURDHUI}T08:00:00.000Z`)), AUJOURDHUI).taches;
});
afterAll(() => {
  base.fermer();
});

describe('T148 : les travaux de chaque planche', () => {
  it('T2-P07 : le désherbage en retard avant le palissage de la semaine', () => {
    expect(tachesDeLaPlanche(taches, EMPLACEMENT.t2p07).map((t) => t.cle.split(':').slice(0, 2).join(':'))).toEqual([`${SERIE.tomate}:travail`, `${SERIE.tomate}:travail`]);
    expect(tachesDeLaPlanche(taches, EMPLACEMENT.t2p07).map((t) => t.tache.enRetard)).toEqual([true, false]);
  });

  it('dit la sorte de travail de chaque planche, et ce qui est fait', () => {
    const grelinette = cleTravail(SERIE.batavia, 0, '2026-07-03');
    const parPlanche = travauxParPlanche(taches, (cle) => cle === grelinette);
    expect(parPlanche.get(EMPLACEMENT.s1g01)?.map((t) => [t.sorte, t.fait])).toEqual([['debut_recolte', false]]);
    expect(parPlanche.get(EMPLACEMENT.t2p01)?.map((t) => [t.sorte, t.fait])).toContainEqual(['travail_sol', true]);
    expect(parPlanche.get(EMPLACEMENT.t2p01)?.map((t) => [t.sorte, t.fait])).toContainEqual(['plantation', false]);
    expect(parPlanche.has(EMPLACEMENT.pcp04)).toBe(false);
  });
});
