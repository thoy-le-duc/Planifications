import { describe, expect, it } from 'vitest';
import { enMilliers, listeCandidats, MAX_CANDIDATS, pageDeCandidats, PHRASE_COUPE, type EmplacementCandidat, type LigneCandidat, type Unite } from './candidats.ts';
import { TAILLE_PAGE } from './pagination.ts';

const planche = (zone: string, n: number): EmplacementCandidat => ({ id: `${zone}-${String(n).padStart(5, '0')}`, code: `P${String(n).padStart(5, '0')}`, zone_id: zone, zone: zone, sorte: 'planche' });
const planches = (zone: string, n: number): EmplacementCandidat[] => Array.from({ length: n }, (_, i) => planche(zone, i + 1));
const poids = (lignes: readonly LigneCandidat[]): number => lignes.reduce((t, l) => t + 1 + ('planches' in l ? l.planches.length : 0), 0);

/** Toutes les pages, du début à la fin. */
function pages(unites: readonly Unite[]): LigneCandidat[][] {
  const toutes: LigneCandidat[][] = [];
  let decalage: number | null = 0;
  while (decalage !== null) {
    const p = pageDeCandidats(unites, decalage);
    toutes.push(p.lignes);
    decalage = p.prochain;
  }
  return toutes;
}

describe('T107 : candidats de trouver_emplacement', () => {
  it('une zone de 450 planches : pages de 200 lignes au plus, la zone en tête de chacune, chaque planche une fois', () => {
    const l = listeCandidats([{ id: 'z', nom: 'Grande serre' }], planches('z', 450), []);
    expect(l).toMatchObject({ coupe: false, nombre: 1 });
    const p = pages(l.unites);
    expect(p).toHaveLength(3);
    for (const page of p) {
      expect(poids(page)).toBeLessThanOrEqual(TAILLE_PAGE);
      expect(page[0]).toMatchObject({ id: 'z', sorte: 'zone', zone: 'Grande serre' });
    }
    const ids = p.flat().flatMap((x) => ('planches' in x ? x.planches.map((y) => y.id) : []));
    expect(ids).toEqual(planches('z', 450).map((x) => x.id));
  });

  it('une zone vide est une ligne, sans planche ; les zones viennent triées par nom, avant les emplacements', () => {
    const e = { ...planche('t', 1), code: 'E1' };
    const l = listeCandidats([{ id: 'b', nom: 'Serre B' }, { id: 'a', nom: 'Serre A' }], planches('b', 2), [e]);
    expect(pageDeCandidats(l.unites, 0)).toEqual({
      lignes: [
        { id: 'a', sorte: 'zone', zone_id: 'a', zone: 'Serre A', planches: [] },
        { id: 'b', sorte: 'zone', zone_id: 'b', zone: 'Serre B', planches: planches('b', 2).map(({ id, code }) => ({ id, code })) },
        e,
      ],
      prochain: null,
    });
    expect(l.nombre).toBe(3);
  });

  it('200 emplacements tiennent en une page, le 201e passe à la suivante', () => {
    const l = listeCandidats([], [], planches('z', 201));
    const p1 = pageDeCandidats(l.unites, 0);
    expect(p1.lignes).toHaveLength(200);
    expect(p1.prochain).toBe(200);
    expect(pageDeCandidats(l.unites, 200)).toEqual({ lignes: [planche('z', 201)], prochain: null });
  });

  it('coupe à 2 000 unités, planches des zones comprises ; exactement 2 000 : pas de coupe', () => {
    expect(listeCandidats([], [], planches('z', MAX_CANDIDATS))).toMatchObject({ coupe: false });
    const coupee = listeCandidats([], [], planches('z', MAX_CANDIDATS + 1));
    expect(coupee.coupe).toBe(true);
    expect(coupee.unites).toHaveLength(MAX_CANDIDATS);
    const zone = listeCandidats([{ id: 'z', nom: 'Immense' }], planches('z', 2100), []);
    expect(zone).toMatchObject({ coupe: true, nombre: 1 });
    expect(zone.unites).toHaveLength(MAX_CANDIDATS);
  });

  it('un décalage au-delà de la liste rend une page vide, sans suite', () => {
    expect(pageDeCandidats(listeCandidats([], [], planches('z', 3)).unites, 50)).toEqual({ lignes: [], prochain: null });
  });

  it('la phrase de coupe dit « 2 000 » et « coupée »', () => {
    expect(enMilliers(2000)).toBe('2 000');
    expect(enMilliers(1234567)).toBe('1 234 567');
    expect(enMilliers(999)).toBe('999');
    expect(PHRASE_COUPE).toContain('2 000');
    expect(PHRASE_COUPE).toMatch(/coupée/);
  });
});
