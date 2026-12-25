/** T157 — ce que les tests d'acceptation (./occupations-reelles.test.ts) ne fixent pas : le jour même, la suite sur la planche, deux téléphones, l'isolement. */
import { describe, expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { detecterConflits } from './conflits.ts';
import { listesArrachees, occupationsReelles, resteAArracher, type SaisieDeCulture } from './occupations-reelles.ts';
import { periodeOccupation } from './occupations.ts';
import { placeLibre } from './place-libre.ts';

const planche = (id = 'p1') => ({ id, fermeId: 'f', supprimeLe: null, zoneId: 'z', code: id, sorte: 'planche', longueurM: 30, largeurM: 0.8, actifDu: '2020-01-01', actifAu: null, remplace: [] }) as unknown as Emplacement;
const occ = (serie: string, o: Record<string, unknown> = {}) =>
  ({ id: `o-${serie}`, fermeId: 'f', supprimeLe: null, emplacementId: 'p1', occupant: { sorte: 'serie', serieId: serie }, place: { unite: 'longueur', longueurM: 30 }, positionM: null, prevuDu: '2027-04-05', prevuAu: '2027-06-07', reel: null, ...o }) as unknown as Occupation;
const saisie = (id: string, serieId: string, etape: SaisieDeCulture['etape'], date: string, s: Partial<SaisieDeCulture> = {}): SaisieDeCulture => ({ id, fermeId: 'f', serieId, type: etape === null ? 'recolte' : 'realise', etape, date, horodatage: `${date}T08:00:00Z`, emplacementIds: ['p1'], remplaceSorte: null, remplaceEvenementId: null, ...s });
const reelles = (occupations: readonly Occupation[], journal: readonly SaisieDeCulture[], aujourdhui: string, emplacements: readonly Emplacement[] = [planche()]) => occupationsReelles({ occupations, journal, aujourdhui, emplacements });
const jour = (d: string) => ({ du: d, au: d });

describe('T157, décision du chef : libre le jour même de l’arrachage', () => {
  it('arraché le matin, replanté l’après-midi : place entière, aucun conflit ; occupée la veille', () => {
    const [o] = reelles([occ('a')], [saisie('1', 'a', 'arrachage', '2027-05-18')], '2027-05-18') as [Occupation];
    expect(periodeOccupation(o)).toEqual({ du: '2027-04-05', au: '2027-05-18' });
    expect(placeLibre(planche(), [o], jour('2027-05-18'))).toMatchObject({ libreCm: 3000 });
    expect(placeLibre(planche(), [o], jour('2027-05-17'))).toMatchObject({ libreCm: 0 });
    expect(detecterConflits(planche(), [o, occ('b', { prevuDu: '2027-05-18', prevuAu: '2027-07-01' })])).toEqual([]);
  });
});

describe('T157 : une autre culture a pris la suite', () => {
  const finie = occ('a');
  const verif = (suite: Occupation, journal: readonly SaisieDeCulture[] = [], emplacements?: readonly Emplacement[]) => reelles([finie, suite], journal, '2027-06-20', emplacements)[0]?.aVerifier === true;

  it('notée en place sur toute la planche : plus de doute', () => {
    const b = occ('b', { prevuDu: '2027-06-08', prevuAu: '2027-08-01' });
    expect(verif(b), 'prévue seulement : le doute reste').toBe(true);
    expect(verif(b, [saisie('1', 'b', 'plantation', '2027-06-09')])).toBe(false);
    expect(verif(b, [saisie('1', 'b', null, '2027-06-12')]), 'une récolte le prouve aussi').toBe(false);
    expect(verif(b, [saisie('1', 'b', 'plantation', '2027-06-05')]), 'plantée avant la fin prévue de la première').toBe(false);
  });

  it('elle tient à côté : la première est peut-être encore là', () => {
    const [a, b] = [occ('a', { place: { unite: 'longueur', longueurM: 10 } }), occ('b', { prevuDu: '2027-06-08', prevuAu: '2027-08-01', place: { unite: 'longueur', longueurM: 10 } })];
    const [r] = reelles([a, b], [saisie('1', 'b', 'plantation', '2027-06-09')], '2027-06-20');
    expect(r?.aVerifier).toBe(true);
    const placees = reelles([{ ...a, positionM: 0 }, { ...b, positionM: 5 }], [saisie('1', 'b', 'plantation', '2027-06-09')], '2027-06-20');
    expect(placees[0]?.aVerifier, 'au même endroit : elle est partie').toBeUndefined();
  });

  it('des mois sans rien noter : une seule réserve par planche, sur la dernière culture', () => {
    const suite = [occ('a', { prevuDu: '2026-03-01', prevuAu: '2026-06-01' }), occ('b', { prevuDu: '2026-06-01', prevuAu: '2026-09-01' }), occ('c', { prevuDu: '2026-09-15', prevuAu: '2026-12-01' })];
    expect(reelles(suite, [], '2027-01-10').map((o) => o.aVerifier === true)).toEqual([false, false, true]);
  });
});

describe('T157 : le journal tel qu’il arrive', () => {
  it('deux téléphones hors ligne notent la même planche : le premier jour compte ; en annuler un ne rend pas la culture', () => {
    const deux = [saisie('1', 'a', 'arrachage', '2027-05-18'), saisie('2', 'a', 'arrachage', '2027-05-20')];
    expect(reelles([occ('a')], deux, '2027-05-21')[0]).toMatchObject({ arracheeLe: '2027-05-18', arrachageId: '1', reel: { au: '2027-05-18' } });
    const annulee = [...deux, saisie('3', 'a', 'arrachage', '2027-05-18', { remplaceSorte: 'annulation', remplaceEvenementId: '1' })];
    expect(reelles([occ('a')], annulee, '2027-05-21')[0]).toMatchObject({ arracheeLe: '2027-05-20' });
  });

  it('une autre ferme n’annule ni ne corrige rien ici', () => {
    const intrus = saisie('2', 'a', 'arrachage', '2027-05-18', { fermeId: 'voisine', remplaceSorte: 'annulation', remplaceEvenementId: '1' });
    expect(reelles([occ('a')], [saisie('1', 'a', 'arrachage', '2027-05-18'), intrus], '2027-05-20')[0]?.arracheeLe).toBe('2027-05-18');
  });

  it('arrachage daté d’avant la plantation notée : rien de libéré, et c’est dit', () => {
    const [o] = reelles([occ('a')], [saisie('1', 'a', 'plantation', '2027-04-10'), saisie('2', 'a', 'arrachage', '2027-04-02')], '2027-05-01');
    expect(o).toMatchObject({ aVerifier: true, reel: { du: '2027-04-10' } });
    expect(placeLibre(planche(), o === undefined ? [] : [o], jour('2027-05-02'))).toMatchObject({ libreCm: 0 });
  });

  it('récolte notée sur toute la série après l’arrachage d’une planche : elle vient de l’autre, aucune réserve', () => {
    const recolte = saisie('2', 'a', null, '2027-05-24', { emplacementIds: ['p1', 'p2'] });
    const p1 = saisie('1', 'a', 'arrachage', '2027-05-18');
    expect(reelles([occ('a')], [p1, recolte], '2027-05-25')[0]?.aVerifier).toBeUndefined();
    const p2 = saisie('3', 'a', 'arrachage', '2027-05-20', { emplacementIds: ['p2'] });
    expect(reelles([occ('a')], [p1, p2, recolte], '2027-05-25')[0]?.aVerifier, 'les deux arrachées avant elle').toBe(true);
  });
});

describe('T157 : ce qui reste à arracher', () => {
  it('planche par planche ; une saisie sans planche vaut pour toutes', () => {
    expect(resteAArracher(['P1', 'p2', 'p3'], [['p1'], ['p3']])).toEqual(['p2']);
    expect(resteAArracher(['p1', 'p2'], [['p1'], []])).toEqual([]);
  });
  it('listes agrégées par SQLite ou Postgres ; illisible : une saisie sans planche', () => {
    expect(listesArrachees('["[\\"p1\\"]",null]')).toEqual([['p1'], []]);
    expect(listesArrachees('[["p1","p2"]]')).toEqual([['p1', 'p2']]);
    for (const v of [null, undefined, 'x', 3]) expect(listesArrachees(v)).toEqual([[]]);
  });
});
