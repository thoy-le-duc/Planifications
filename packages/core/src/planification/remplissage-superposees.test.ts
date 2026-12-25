/** T144 — deux téléphones hors ligne ont planté au même endroit : les deux cultures sont gardées, la place libre reste prudente. */
import { expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { detecterConflits } from './conflits.ts';
import { bandePlanche, remplir } from './remplissage.ts';

const planche = { id: 'p1', fermeId: 'f', supprimeLe: null, zoneId: 'z', code: 'P1', sorte: 'planche', longueurM: 40, actifDu: '2020-01-01', actifAu: null } as unknown as Emplacement;
const occ = (id: string, longueurM: number, positionM: number) =>
  ({ id, fermeId: 'f', supprimeLe: null, emplacementId: 'p1', occupant: { sorte: 'serie', serieId: id }, place: { unite: 'longueur', longueurM }, positionM, prevuDu: '2027-04-01', prevuAu: '2027-09-01', reel: null }) as unknown as Occupation;
const remplirAvec = (occupations: readonly Occupation[]) =>
  remplir({ demandes: [{ cle: 'a', plants: 100 }], densite: { facon: 'rangs', rangs: 1, ecartementCm: 50 }, planches: [{ emplacement: planche, occupations }], periode: { du: '2027-05-03', au: '2027-07-05' } });

it('chacune compte en entier : 15 m et 15 m au même endroit laissent 10 m, pas 25', () => {
  const occupations = [occ('a', 15, 0), occ('b', 15, 0)];
  expect(detecterConflits(planche, occupations).map((c) => [c.sorte, c.occupations])).toEqual([['chevauchement', ['a', 'b']]]);
  const r = remplirAvec(occupations);
  expect(r.placements.map((p) => [p.positionCm, p.quantite])).toEqual([[1500, 1000]]);
  expect(bandePlanche(planche, occupations, '2027-05-03')).toMatchObject([
    { sorte: 'pris', deCm: 0, aCm: 1500 },
    { sorte: 'libre', deCm: 1500, aCm: 2500 },
  ]);
});

it('à deux, plus longues que la planche : rien n’est offert', () => {
  expect(remplirAvec([occ('a', 25, 0), occ('b', 25, 5)]).placements).toEqual([]);
});
