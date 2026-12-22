/** Tests d'acceptation T111 : la ferme de démo a des arbres, un bassin et une cour, valides pour la base. */
import { describe, expect, it } from 'vitest';
import { lignesDeLaDemo } from './remplir.ts';

const lignes = (k: string) => lignesDeLaDemo('2026-09-30', new Date('2026-09-30T08:00:00.000Z')).get(k) ?? [];

describe('T111 : arbres de la ferme de démo', () => {
  it('20 à 60 arbres de trois sortes au moins, de la ferme de la démo, dans les bornes', () => {
    const arbres = lignes('arbre');
    expect(arbres.length).toBeGreaterThanOrEqual(20);
    expect(arbres.length).toBeLessThanOrEqual(60);
    const ferme = lignes('ferme')[0]?.id;
    for (const a of arbres) {
      expect(a.ferme_id).toBe(ferme);
      expect(Number(a.rayon_m)).toBeGreaterThanOrEqual(0.3);
      expect(Number(a.rayon_m)).toBeLessThanOrEqual(15);
      expect(Number(a.hauteur_m)).toBeGreaterThanOrEqual(0.5);
      expect(Number(a.hauteur_m)).toBeLessThanOrEqual(40);
    }
    expect(new Set(arbres.map((a) => a.sorte)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(arbres.map((a) => a.id)).size).toBe(arbres.length);
  });
  it('au moins un bassin et une cour, au contour d’au moins 3 points', () => {
    const surfaces = lignes('surface_plan');
    expect(surfaces.map((s) => s.genre)).toEqual(expect.arrayContaining(['bassin', 'cour']));
    for (const s of surfaces) expect((JSON.parse(String(s.contour)) as unknown[]).length).toBeGreaterThanOrEqual(3);
  });
});
