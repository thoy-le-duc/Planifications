/** T128 — le dessin des toitures : maillages, effacement par serre, et le compte des appels de dessin (serres fictives). */
import { describe, expect, it } from 'vitest';
import type { Couverture } from '@planif/core/placement';
import type { BatimentPlan } from '../plan/calculs.ts';
import { distanceAuToit, maillagesToiture, OPACITE_VERRE, opaciteVerreDuToit } from './toiture.ts';
import { versScene, type Scene } from './scene.ts';
import type { Plan } from '../plan/calculs.ts';
import { appelsHorsPlants } from './Vue3d.tsx';

const bati = (i: number, type: BatimentPlan['type'], couverture?: Couverture): BatimentPlan => ({
  id: `b${String(i)}`, nom: `B${String(i)}`, type, longueurM: 40, largeurM: 28.8, hauteurM: 6, centre: { x: 60 * i, y: 0 }, orientationDeg: 90, zoneId: null, ...(type === 'serre_chapelle' ? { nbChapelles: 3 } : {}), ...(couverture && { couverture }),
});
const scene = (...batiments: BatimentPlan[]): Scene => versScene({ semaines: [{ libelle: 'S1' }], lignes: [], batiments } as unknown as Plan, 0);
const TYPES = ['serre_chapelle', 'serre_chapelle', 'serre_chapelle', 'hangar', 'hangar', 'hangar', 'hangar'] as const;
const COUVERTURES = ['verre_solaire', 'verre', 'bache', 'tuile', 'tole_rouge', 'tole_grise', 'solaire'] as const;

describe('T128 : maillages de la toiture', () => {
  it('toutes les couvertures à la fois : deux appels de dessin de plus au plus', () => {
    const avant = appelsHorsPlants(scene(...TYPES.map((t, i) => bati(i, t))));
    const apres = appelsHorsPlants(scene(...TYPES.map((t, i) => bati(i, t, COUVERTURES[i]))));
    expect(apres - avant).toBe(2);
    expect(appelsHorsPlants(scene(bati(0, 'hangar', 'solaire'))) - appelsHorsPlants(scene(bati(0, 'hangar')))).toBe(1);
    expect(appelsHorsPlants(scene(bati(0, 'hangar', 'tuile')))).toBe(appelsHorsPlants(scene(bati(0, 'hangar'))));
  });

  it('rien à dessiner sans verre ni panneaux ; un hangar solaire : son seul pan sud, sans verre', () => {
    const vide = maillagesToiture(scene(bati(0, 'serre_chapelle'), bati(1, 'serre_chapelle', 'bache'), bati(2, 'hangar', 'tuile')).batiments);
    expect([vide.opaque.plages, vide.verre.plages]).toEqual([[], []]);
    const { opaque, verre } = maillagesToiture(scene(bati(0, 'hangar', 'solaire')).batiments);
    expect(verre.plages).toEqual([]);
    expect(opaque.positions).toHaveLength(6 * 3);
    // Tourné vers le sud (+z) et vers le ciel.
    expect(opaque.normales[1]).toBeGreaterThan(0);
    expect(opaque.normales[2]).toBeGreaterThan(0);
  });

  it('les plages couvrent tous les sommets, bâtiment après bâtiment ; chaque face est orientée comme sa normale, unitaire', () => {
    const m = maillagesToiture(scene(bati(0, 'serre_chapelle', 'verre_solaire'), bati(1, 'hangar', 'solaire'), bati(2, 'serre_tunnel', 'verre')).batiments);
    for (const { positions: p, normales: n, cases, plages } of [m.opaque, m.verre]) {
      expect(n).toHaveLength(p.length);
      expect(cases).toHaveLength((p.length / 3) * 2);
      let fin = 0;
      for (const q of plages) {
        expect(q.debut).toBe(fin);
        expect([q.debut, q.toit, q.cheneaux, q.fin]).toEqual([q.debut, q.toit, q.cheneaux, q.fin].sort((a, b) => a - b));
        fin = q.fin;
      }
      expect(fin).toBe(p.length / 3);
      const v = (t: readonly number[], i: number): [number, number, number] => [t[i] ?? NaN, t[i + 1] ?? NaN, t[i + 2] ?? NaN];
      for (let i = 0; i < p.length; i += 9) {
        const [a, b, c, nn] = [v(p, i), v(p, i + 3), v(p, i + 6), v(n, i)];
        const [u, w] = [b.map((x, k) => x - (a[k] ?? 0)), c.map((x, k) => x - (a[k] ?? 0))] as [[number, number, number], [number, number, number]];
        const croix = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        expect(croix.reduce((s, x, k) => s + x * (nn[k] ?? 0), 0)).toBeGreaterThan(0);
        expect(Math.hypot(...nn)).toBeCloseTo(1, 6);
      }
    }
  });

  it('la distance se mesure à l’emprise tournée, pas au centre : nulle au-dessus du toit au ras, celle du bord dehors', () => {
    const [b] = scene(bati(0, 'serre_chapelle', 'verre')).batiments;
    if (b === undefined) throw new Error('serre absente');
    expect(distanceAuToit(b, { x: 19, y: 3, z: 0 })).toBeCloseTo(0, 6);
    expect(distanceAuToit(b, { x: 30, y: 3, z: 0 })).toBeCloseTo(10, 6);
    expect(distanceAuToit(b, { x: 0, y: 56, z: 0 })).toBeCloseTo(50, 6);
  });

  it('le verre : effacé avec le toit, plus clair de loin sans devenir opaque, léger vu de dedans', () => {
    expect(opaciteVerreDuToit(0, false)).toBe(0);
    expect(opaciteVerreDuToit(1, false)).toBeLessThan(0.6);
    expect(opaciteVerreDuToit(1, true)).toBeLessThan(OPACITE_VERRE / 2);
  });
});
