/**
 * Tests d'acceptation T154 — « j'ai arraché les 7 rangs de gauche d'asperges », et le nombre sans côté.
 *
 * Contrat nouveau : type d'action 'arracher' (modèle et proposition) ; `EmplacementDictee.especesEnPlace`
 * (espèces des plantations en place sur la planche) ; problème 'rien_a_arracher'. « Les N de gauche
 * d'asperges » se compte parmi les planches qui portent des asperges en place (dans la zone dite, ou la
 * seule zone qui en a). La proposition porte `groupe` (zone et côté) et aucun `plantation`.
 */
import { describe, expect, it } from 'vitest';
import { verifierProposition, type ActionModele, type FermeDictee } from './index.ts';

const rang = (zoneId: string, prefixe: string, i: number, especes: readonly string[]) => ({
  id: `${prefixe}${String(i)}`, zoneId, code: `${prefixe}${String(i)}`, rang: true, surPlan: { x: i, y: 0, capDeg: 0 }, occupee: especes.length > 0, especesEnPlace: especes,
});
const suite = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, k) => de + k);
/** 20 rangs d'ouest en est ; les asperges sur `de`…20. */
const ferme = (de = 1, autres: FermeDictee['emplacements'] = []): FermeDictee => ({
  zones: [{ id: 'z', nom: 'Champ' }, { id: 'z2', nom: 'Verger' }],
  emplacements: [...suite(1, 20).map((i) => rang('z', 'R', i, i >= de ? ['asp'] : [])), ...autres],
  especes: [{ id: 'asp', nom: 'Asperge', perenne: true }, { id: 'kiwi', nom: 'Kiwi', perenne: true }, { id: 'car', nom: 'Carotte' }],
  varietes: [],
  itineraires: [],
});
const ids = (de: number, a: number) => suite(de, a).map((i) => `R${String(i)}`);

function dire(a: Partial<ActionModele>, f = ferme()) {
  const r = verifierProposition({ actions: [{ type: 'arracher', espece: 'asperge', temps: 'passe', ...a }] }, f, { aujourdhui: '2026-12-24', ici: null });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.ok ? r.actions[0] : undefined;
}

describe('T154 dictée : arracher', () => {
  it('« les 7 rangs de gauche d’asperges » : R1 à R7, aujourd’hui, sans zone dite', () => {
    const x = dire({ cote: 'gauche', nombre: 7 });
    expect([x?.type, x?.emplacementIds, x?.date, x?.problemes]).toEqual(['arracher', ids(1, 7), '2026-12-24', []]);
    expect(x?.groupe).toEqual({ zoneId: 'z', planches: { sorte: 'cote', cote: 'gauche', nombre: 7 } });
    expect(x?.plantation).toBeUndefined();
  });
  it('compté parmi les rangs d’asperges, pas parmi tous les rangs de la zone', () => {
    expect(dire({ cote: 'gauche', nombre: 7 }, ferme(8))?.emplacementIds).toEqual(ids(8, 14));
  });
  it('« les asperges », sans groupe : tous les rangs qui en portent ; hier reste hier', () => {
    const x = dire({ decalageJours: -1 }, ferme(8));
    expect([x?.emplacementIds, x?.date]).toEqual([ids(8, 20), '2026-12-23']);
  });
  it.each<[string, Partial<ActionModele>, FermeDictee, string]>([
    ['plus de rangs que d’asperges', { cote: 'gauche', nombre: 14 }, ferme(8), 'trop_peu_de_planches'],
    ['un nombre sans côté ni planches', { nombre: 7 }, ferme(), 'planche_ambigue'],
    ['des asperges dans deux zones, aucune dite', { cote: 'gauche', nombre: 1 }, ferme(1, [rang('z2', 'V', 1, ['asp'])]), 'zone_manquante'],
    ['rien de cette culture en place', { espece: 'kiwi' }, ferme(), 'rien_a_arracher'],
    ['une annuelle', { espece: 'carotte' }, ferme(), 'rien_a_arracher'],
    ['un rang nommé sans asperges', { zone: 'Champ', rangs: [2] }, ferme(8), 'rien_a_arracher'],
    ['à venir', { quand: null, decalageJours: 3, temps: 'futur' }, ferme(), 'date_future'],
  ])('rien de deviné : %s', (_nom, a, f, probleme) => {
    expect(dire(a, f)?.problemes).toContain(probleme);
  });
});

describe('T154 dictée : un nombre sans côté, à côté de planches déjà nommées, est ignoré', () => {
  it('arrachage : « les 2 rangs, 3 et 4 »', () => {
    const x = dire({ zone: 'Champ', rangs: [3, 4], nombre: 2 });
    expect([x?.emplacementIds, x?.problemes]).toEqual([['R3', 'R4'], []]);
  });
  it('plantation (reste de T142)', () => {
    const x = dire({ type: 'planter', zone: 'Champ', rangs: [1, 2], nombre: 2, annee: 2019 }, ferme(8));
    expect([x?.emplacementIds, x?.problemes]).toEqual([['R1', 'R2'], []]);
  });
});
