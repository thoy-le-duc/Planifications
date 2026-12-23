/**
 * T122b (règle 4) — le grain du sol : une petite texture calculée (rien à télécharger), qui se répète sans couture et ne change pas la
 * couleur moyenne, pour que la palette (T101) reste celle qu'on voit de loin.
 */
import { describe, expect, it } from 'vitest';
import { COTE_GRAIN, grainDuSol } from './texture-sol.ts';

const g = grainDuSol();
const canal = (k: number): number[] => Array.from({ length: COTE_GRAIN * COTE_GRAIN }, (_, i) => g[i * 4 + k] ?? 0);

describe('grainDuSol', () => {
  it('128 pixels de côté au plus, quatre canaux, la même à chaque ouverture', () => {
    expect(COTE_GRAIN).toBeLessThanOrEqual(128);
    expect(g.length).toBe(COTE_GRAIN * COTE_GRAIN * 4);
    expect(grainDuSol()).toEqual(g);
  });

  it('centrée sur le gris moyen, avec un vrai contraste, pour l’herbe, la terre et les grandes taches', () => {
    for (const k of [0, 1, 2]) {
      const v = canal(k);
      const moyenne = v.reduce((s, x) => s + x, 0) / v.length;
      const ecart = Math.sqrt(v.reduce((s, x) => s + (x - moyenne) ** 2, 0) / v.length);
      expect(moyenne, `canal ${String(k)}`).toBeGreaterThan(118);
      expect(moyenne, `canal ${String(k)}`).toBeLessThan(138);
      expect(ecart, `canal ${String(k)}`).toBeGreaterThan(18);
    }
  });

  it('se répète sans couture : le saut d’un bord à l’autre n’est pas plus grand qu’entre deux colonnes voisines', () => {
    for (const k of [0, 1, 2]) {
      const v = canal(k);
      const saut = (a: number, b: number): number => {
        let s = 0;
        for (let j = 0; j < COTE_GRAIN; j += 1) s += Math.abs((v[j * COTE_GRAIN + a] ?? 0) - (v[j * COTE_GRAIN + b] ?? 0));
        return s / COTE_GRAIN;
      };
      let voisins = 0;
      for (let i = 0; i < COTE_GRAIN - 1; i += 1) voisins += saut(i, i + 1);
      expect(saut(COTE_GRAIN - 1, 0), `canal ${String(k)}`).toBeLessThan((voisins / (COTE_GRAIN - 1)) * 1.8);
    }
  });
});
