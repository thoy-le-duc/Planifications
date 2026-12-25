/** Tests d'acceptation T143 — place libre (trous, centimètres, pains) et récolte possible. Contrat : ./test/contrat.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../index.ts';
import { charger } from './test/charger.ts';

type Libre = { unite: 'cm'; libreCm: number; plusGrandTrouCm: number | null } | { unite: 'places'; libre: number };
interface Traitement {
  id: string;
  date: string;
  horodatage: string;
  emplacementIds: readonly string[];
  remplaceSorte: 'correction' | 'annulation' | null;
  remplaceEvenementId: string | null;
  produitPhytoId: string | null;
  recolteAutoriseeLe: string | null;
  cultureId: string | null;
}
interface Module {
  readonly placeLibre: (e: Emplacement, o: readonly Occupation[], p: { du: string; au: string }) => Libre;
  readonly recoltePossible: (e: { traitements: readonly Traitement[]; emplacementIds: readonly string[]; cultureIds: readonly string[]; date: string; donneesAJour: boolean }) => {
    verdict: string;
    recolteAutoriseeLe: string | null;
    emplacementIds: readonly string[];
  };
}

let m: Module;
beforeAll(async () => {
  m = await charger<Module>('../index.ts', 'les calculs des questions', ['placeLibre', 'recoltePossible']);
});

const planche = (p: Record<string, unknown> = {}) =>
  ({ id: 'p1', fermeId: 'f', supprimeLe: null, zoneId: 'z', code: 'P1', sorte: 'planche', longueurM: 30, largeurM: 0.8, actifDu: '2020-01-01', actifAu: null, remplace: [], placementXM: null, placementYM: null, orientationDeg: null, ...p }) as unknown as Emplacement;
const gouttiere = () => planche({ sorte: 'gouttiere', longueurM: 20, nombrePains: 20, nombrePlaces: null });
let n = 0;
const occ = (longueurM: number, o: Record<string, unknown> = {}) =>
  ({
    id: `o${String(++n)}`, fermeId: 'f', supprimeLe: null, emplacementId: 'p1', occupant: { sorte: 'serie', serieId: 's' }, place: { unite: 'longueur', longueurM },
    positionM: null, prevuDu: '2026-05-01', prevuAu: '2026-09-01', reel: null, ...o,
  }) as unknown as Occupation;
const JOUR = { du: '2026-06-10', au: '2026-06-10' };

describe('T143 : place libre', () => {
  const cm = (libreCm: number, plusGrandTrouCm: number | null) => ({ unite: 'cm', libreCm, plusGrandTrouCm });

  it('planche vide : tout, d’un seul tenant', () => {
    expect(m.placeLibre(planche(), [], JOUR)).toMatchObject(cm(3000, 3000));
  });

  it('trous : 10 m à 5 m → 20 m libres, le plus grand trou fait 15 m', () => {
    expect(m.placeLibre(planche(), [occ(10, { positionM: 5 })], JOUR)).toMatchObject(cm(2000, 1500));
  });

  it('deux cultures placées avec un trou au milieu : la somme des longueurs ne suffit pas', () => {
    expect(m.placeLibre(planche(), [occ(5, { positionM: 0 }), occ(5, { positionM: 25 })], JOUR)).toMatchObject(cm(2000, 2000));
    expect(m.placeLibre(planche(), [occ(5, { positionM: 10 })], JOUR)).toMatchObject(cm(2500, 1500));
  });

  it('tronçons qui se recouvrent : chacun compte en entier (comme la fiche 3D), le trou ne dépasse pas la place, jamais négatif', () => {
    expect(m.placeLibre(planche(), [occ(10, { positionM: 0 }), occ(10, { positionM: 5 })], JOUR)).toMatchObject(cm(1000, 1000));
    expect(m.placeLibre(planche(), [occ(30), occ(30)], JOUR)).toMatchObject({ libreCm: 0 });
  });

  it('sans position : le total est connu, pas le trou', () => {
    expect(m.placeLibre(planche(), [occ(12.5)], JOUR)).toMatchObject(cm(1750, null));
  });

  it('jamais d’arrondi qui invente de la place', () => {
    const trois = (l: number) => m.placeLibre(planche(), [occ(l)], JOUR) as { libreCm: number };
    expect(trois(10.004).libreCm).toBeLessThanOrEqual(1999);
    expect((m.placeLibre(planche({ longueurM: 29.999 }), [], JOUR) as { libreCm: number }).libreCm).toBe(2999);
    expect(m.placeLibre(planche({ longueurM: 0.3 }), [occ(0.1), occ(0.2)], JOUR)).toMatchObject({ libreCm: 0 });
    expect(m.placeLibre(planche({ longueurM: 0.3 }), [occ(0.1)], JOUR)).toMatchObject({ libreCm: 20 });
  });

  it('libérée le jour de sa fin, prise le jour de son début ; le réel prime', () => {
    const o = occ(10, { prevuDu: '2026-06-01', prevuAu: '2026-06-10' });
    expect(m.placeLibre(planche(), [o], JOUR)).toMatchObject({ libreCm: 3000 });
    expect(m.placeLibre(planche(), [o], { du: '2026-06-09', au: '2026-06-09' })).toMatchObject({ libreCm: 2000 });
    expect(m.placeLibre(planche(), [occ(10, { prevuDu: '2026-06-01', prevuAu: '2026-07-01', reel: { du: '2026-06-01', au: '2026-06-05' } })], JOUR)).toMatchObject({ libreCm: 3000 });
  });

  it('sur une période : libre tous les jours ; deux cultures qui se suivent ne s’additionnent pas', () => {
    const periode = { du: '2026-06-15', au: '2026-06-21' };
    expect(m.placeLibre(planche(), [occ(8, { prevuDu: '2026-06-17' })], periode)).toMatchObject({ libreCm: 2200 });
    const suite = [occ(20, { prevuDu: '2026-05-01', prevuAu: '2026-06-01' }), occ(20, { prevuDu: '2026-06-01', prevuAu: '2026-07-01' })];
    const r = m.placeLibre(planche(), suite, { du: '2026-05-15', au: '2026-06-15' }) as { libreCm: number };
    expect(r.libreCm).toBeLessThanOrEqual(1000);
  });

  it('occupation supprimée (annulée) ou d’une autre planche : ne compte pas', () => {
    expect(m.placeLibre(planche(), [occ(30, { supprimeLe: '2026-06-01T00:00:00Z' }), occ(30, { emplacementId: 'autre' })], JOUR)).toMatchObject({ libreCm: 3000 });
  });

  it('pérenne sans fin, et année seule dans l’année : la place est prise', () => {
    const perenne = occ(30, { occupant: { sorte: 'plantation', plantationId: 'x' }, prevuDu: '2019-01-01', prevuAu: '9999-12-31' });
    expect(m.placeLibre(planche(), [perenne], JOUR)).toMatchObject({ libreCm: 0 });
    const annee = occ(30, { occupant: { sorte: 'plantation', plantationId: 'x' }, prevuDu: '2026-01-01', prevuAu: '9999-12-31', anneeSeule: true });
    expect(m.placeLibre(planche(), [annee], JOUR)).toMatchObject({ libreCm: 0 });
  });

  it('quantité illisible : rien n’est dit libre ; planche hors service : rien', () => {
    for (const l of [Number.NaN, -5]) expect(m.placeLibre(planche(), [occ(l)], JOUR), String(l)).toMatchObject({ libreCm: 0 });
    expect(m.placeLibre(planche({ actifAu: '2026-06-01' }), [], JOUR)).toMatchObject({ libreCm: 0 });
  });

  it('gouttière : en pains, jamais en mètres', () => {
    const pains = (p: number, o: Record<string, unknown> = {}) => occ(0, { place: { unite: 'places', nombrePlaces: p }, ...o });
    expect(m.placeLibre(gouttiere(), [pains(14)], JOUR)).toEqual(expect.objectContaining({ unite: 'places', libre: 6 }));
    expect(m.placeLibre(gouttiere(), [pains(30)], JOUR)).toMatchObject({ libre: 0 });
  });

  it('gouttière cultivée en mètres (avant T152) : aucun pain n’est annoncé libre', () => {
    expect(m.placeLibre(gouttiere(), [occ(20)], JOUR)).toMatchObject({ unite: 'places', libre: 0 });
  });
});

describe('T143 : récolte possible (jamais « oui » en cas de doute)', () => {
  const t = (p: Partial<Traitement> = {}): Traitement => ({
    id: 't1', date: '2026-06-08', horodatage: '2026-06-08T08:00:00.000Z', emplacementIds: ['p1'], remplaceSorte: null, remplaceEvenementId: null,
    produitPhytoId: 'prod', recolteAutoriseeLe: '2026-06-15', cultureId: null, ...p,
  });
  const demander = (traitements: readonly Traitement[], p: { emplacementIds?: string[]; date?: string; donneesAJour?: boolean; cultureIds?: string[] } = {}) =>
    m.recoltePossible({ traitements, emplacementIds: p.emplacementIds ?? ['p1'], cultureIds: p.cultureIds ?? ['s'], date: p.date ?? '2026-06-10', donneesAJour: p.donneesAJour ?? true });

  it('délai en cours : interdite jusqu’à la date ; permise au jour dit', () => {
    expect(demander([t()])).toMatchObject({ verdict: 'interdite', recolteAutoriseeLe: '2026-06-15', emplacementIds: ['p1'] });
    expect(demander([t()], { date: '2026-06-14' }).verdict).toBe('interdite');
    expect(demander([t()], { date: '2026-06-15' }).verdict).toBe('aucun_delai_note');
  });

  it('une planche seule traitée : elle seule est interdite', () => {
    expect(demander([t()], { emplacementIds: ['p1', 'p2'] })).toMatchObject({ verdict: 'interdite', emplacementIds: ['p1'] });
    expect(demander([t()], { emplacementIds: ['p2'] }).verdict).toBe('aucun_delai_note');
  });

  it('délai inconnu ou illisible : doute', () => {
    for (const r of [null, '', 'bientôt']) expect(demander([t({ recolteAutoriseeLe: r })]).verdict, String(r)).toBe('doute');
    expect(demander([t({ produitPhytoId: null, recolteAutoriseeLe: null })]).verdict).toBe('doute');
  });

  it('une interdiction connue l’emporte sur un doute', () => {
    expect(demander([t(), t({ id: 't2', recolteAutoriseeLe: null })])).toMatchObject({ verdict: 'interdite', recolteAutoriseeLe: '2026-06-15' });
  });

  it('téléphone pas à jour : jamais plus que le doute ; l’interdiction saisie ici reste dite', () => {
    expect(demander([], { donneesAJour: false }).verdict).toBe('doute');
    expect(demander([t()], { donneesAJour: false }).verdict).toBe('interdite');
  });

  it('traitement annulé : plus d’interdiction', () => {
    const annulation = t({ id: 't2', horodatage: '2026-06-08T09:00:00.000Z', remplaceSorte: 'annulation', remplaceEvenementId: 't1' });
    expect(demander([t(), annulation]).verdict).toBe('aucun_delai_note');
  });

  it('traitement sans emplacement (kiwis) : toute la culture', () => {
    expect(demander([t({ emplacementIds: [], cultureId: 's' })]).verdict).toBe('interdite');
    expect(demander([t({ emplacementIds: [], cultureId: 'autre' })]).verdict).toBe('aucun_delai_note');
  });
});
