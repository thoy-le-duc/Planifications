/**
 * Test d'acceptation T144 — DÉPEND DE T143 (./place-libre.ts, pas sur cette branche tant que T143
 * n'est pas fusionnée dans main) : la règle de la place libre est UNIQUE. Ce que `remplir` offre sur
 * une planche vaut exactement ce que `placeLibre` (T143) dit libre ; jamais plus.
 * `placeLibre` compte ses deux bornes comprises : la période d'une culture y est [du, au − 1 jour].
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { ajouterJours, type DateCalendaire } from '../dates/index.ts';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { charger } from './test/charger-t144.ts';

type Libre = (e: Emplacement, o: readonly Occupation[], p: { du: string; au: string }) => { unite: string; libreCm?: number };
type Remplir = (d: unknown) => { restes: { libre: number }[]; placements: unknown[] };
let placeLibre: Libre;
let remplir: Remplir;
beforeAll(async () => {
  placeLibre = (await charger<{ placeLibre: Libre }>('../place-libre.ts', 'la place libre de T143 (fusionner T143)', ['placeLibre'])).placeLibre;
  remplir = (await charger<{ remplir: Remplir }>('../remplissage.ts', 'le remplissage des planches', ['remplir'])).remplir;
});

const e = { id: 'p1', fermeId: 'f', supprimeLe: null, zoneId: 'z', code: 'P1', sorte: 'planche', longueurM: 40, actifDu: '2020-01-01', actifAu: null } as unknown as Emplacement;
const occ = (id: string, metres: number, positionM: number | null, du: string, au: string) =>
  ({ id, fermeId: 'f', supprimeLe: null, emplacementId: 'p1', occupant: { sorte: 'serie', serieId: id }, place: { unite: 'longueur', longueurM: metres }, positionM, prevuDu: du, prevuAu: au, reel: null }) as unknown as Occupation;

const PERIODE = { du: '2027-05-03', au: '2027-09-06' };

describe('T144 et T143 : une seule place libre', () => {
  const cas: Readonly<Record<string, Occupation[]>> = {
    'planche vide': [],
    'trou au milieu': [occ('a', 10, 10, '2027-04-05', '2027-07-05')],
    'arrivée en cours de culture': [occ('a', 20, 0, '2027-08-30', '2027-11-01')],
    'bornes qui se touchent': [occ('a', 40, 0, '2027-03-01', '2027-05-03'), occ('b', 40, 0, '2027-09-06', '2027-12-01')],
    'deux sans position qui se suivent': [occ('a', 15, null, '2027-04-01', '2027-06-01'), occ('b', 15, null, '2027-06-01', '2027-08-01')],
  };
  for (const [nom, occupations] of Object.entries(cas))
    it(nom, () => {
      const dit = placeLibre(e, occupations, { du: PERIODE.du, au: ajouterJours(PERIODE.au as DateCalendaire, -1) });
      const r = remplir({ demandes: [], densite: { facon: 'rangs', rangs: 1, ecartementCm: 50 }, planches: [{ emplacement: e, occupations }], periode: PERIODE });
      expect(r.restes[0]?.libre).toBe(dit.libreCm);
    });
});
