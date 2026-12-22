/**
 * T111 (décision du chef, suite de T97) : « Vider le plan » retire aussi les arbres et les surfaces (bassins, cours). Contrat :
 *   FermePourRetrait : `arbres?` et `surfaces?`, [{ id }], lignes non supprimées ; absents : aucun (une ferme d'avant T111).
 *   Retrait.ordre    : 'arbre' puis 'surface_plan', après les points du plan ; rien ne les retient (ni culture, ni rangement).
 *   Retrait.comptes  : `arbres` et `surfaces`, absents quand il n'y en a pas ; le résumé les dit.
 *   Retirer un bâtiment ne touche ni arbre ni surface.
 */
import { describe, expect, it } from 'vitest';
import { calculerRetrait, type FermePourRetrait } from './retrait.ts';

const JOUR = '2026-12-22';
const VIDE: FermePourRetrait = { batiments: [], zones: [], planches: [], chemins: [], points: [], lieux: [], places: [], outils: [], occupations: [], assolements: [], recoltes: [] };
const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${p}${String(i)}` }));
const plan = { sorte: 'plan' } as const;

describe('T111 : « Vider le plan » et le décor', () => {
  it('retire les arbres et les surfaces après tout le reste, et les compte', () => {
    const r = calculerRetrait({ ...VIDE, batiments: [{ id: 'b', nom: 'Hangar', zoneId: null }], chemins: [{ id: 'c' }], arbres: ids('a', 2), surfaces: ids('s', 1) }, plan, JOUR);
    expect(r.ordre.map((e) => [e.table, e.id])).toEqual([['batiment', 'b'], ['chemin', 'c'], ['arbre', 'a0'], ['arbre', 'a1'], ['surface_plan', 's0']]);
    expect([r.comptes.arbres, r.comptes.surfaces]).toEqual([2, 1]);
    expect(r.resume).toBe('1 bâtiment, 1 chemin, 2 arbres, 1 bassin ou cour seront retirés');
    expect(r.refus).toBeNull();
  });

  it.each([
    [{ arbres: ids('a', 1) }, '1 arbre sera retiré'],
    [{ surfaces: ids('s', 1) }, '1 bassin ou cour sera retiré'],
    [{ surfaces: ids('s', 3) }, '3 bassins et cours seront retirés'],
  ])('résumé d’un décor seul (%#)', (o, attendu) => {
    expect(calculerRetrait({ ...VIDE, ...o }, plan, JOUR).resume).toBe(attendu);
  });

  it('sans décor (ferme d’avant T111) : comptes inchangés', () => {
    const r = calculerRetrait({ ...VIDE, chemins: [{ id: 'c' }] }, plan, JOUR);
    expect(Object.keys(r.comptes).sort()).toEqual(['batiments', 'chemins', 'lieux', 'planches', 'points', 'zones']);
  });

  it('retirer un bâtiment laisse les arbres et les surfaces', () => {
    const r = calculerRetrait({ ...VIDE, batiments: [{ id: 'b', nom: 'Hangar', zoneId: null }], arbres: ids('a', 3), surfaces: ids('s', 2) }, { sorte: 'batiment', batimentId: 'b' }, JOUR);
    expect(r.ordre).toEqual([{ table: 'batiment', id: 'b' }]);
  });

  it('500 écritures au plus, décor compris : au-delà, rien n’est retiré', () => {
    expect(calculerRetrait({ ...VIDE, arbres: ids('a', 499), surfaces: ids('s', 1) }, plan, JOUR).refus).toBeNull();
    const r = calculerRetrait({ ...VIDE, arbres: ids('a', 500), surfaces: ids('s', 1) }, plan, JOUR);
    expect(r.refus).toMatch(/501 éléments, 500 au plus/);
    expect(r.refus).toMatch(/arbres/);
    expect(r.ordre).toEqual([]);
  });
});
