/** T133 : ce qui se raccorde se voit raccordé, et aucun mât n'est planté sur une route. Ferme fictive, repère de la scène. */
import { describe, expect, it } from 'vitest';
import { genererEclairages } from './eclairages.ts';
import { el, lignesDe, plusProche } from './reseau-chemins.ts';
import type { CheminScene, PointScene } from './scene.ts';
import { couchesVoirie } from './voirie.ts';

/** Comme versScene : l'angle d'un segment y regarde vers son début. */
const chemin = (id: string, nature: 'route' | 'chemin' | 'piste', largeur: number, pts: readonly PointScene[]): CheminScene => ({
  id, nom: null, largeur, epaisseur: 0.02, nature,
  segments: pts.slice(1).map((b, i) => {
    const a = el(pts, i);
    return { cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, longueur: Math.hypot(b.x - a.x, b.z - a.z), angle: Math.atan2(a.x - b.x, a.z - b.z) };
  }),
});
const ROUTE = chemin('r', 'route', 6, [{ x: 0, z: -100 }, { x: 0, z: 100 }]);
const longueurGravier = (x0: number): number =>
  (couchesVoirie([ROUTE, chemin('a', 'chemin', 4, [{ x: x0, z: 0 }, { x: 60, z: 0 }])]).find((c) => c.matiere === 'gravier')?.boites ?? []).reduce((s, b) => s + b.ez, 0);

describe('T133 : raccords', () => {
  it('une ligne se relit dans l’ordre de ses points, quel que soit le sens de ses segments', () => {
    const pts = [{ x: 0, z: 0 }, { x: 40, z: 0 }, { x: 40, z: -25 }, { x: 10, z: -30 }];
    for (const [i, p] of (lignesDe([chemin('l', 'chemin', 3, pts)])[0]?.points ?? []).entries()) expect(Math.hypot(p.x - el(pts, i).x, p.z - el(pts, i).z)).toBeLessThan(1e-9);
  });
  it('un bout à 2 m de l’axe, ou au bord de la route, est prolongé jusqu’à l’axe ; à 12 m, non', () => {
    expect(longueurGravier(2)).toBeCloseTo(60, 6);
    expect(longueurGravier(3)).toBeCloseTo(60, 6);
    expect(longueurGravier(12)).toBeCloseTo(48, 6);
  });
  it('aucun lampadaire sur une route ni sur un chemin, aucun le long d’un passage', () => {
    const chemins = [ROUTE, chemin('a', 'chemin', 4, [{ x: 0, z: 4 }, { x: 60, z: 4 }]), chemin('b', 'chemin', 4, [{ x: 0, z: -19 }, { x: 60, z: -19 }])];
    const { lampadaires } = genererEclairages({ volumes: [], batiments: [], chemins });
    expect(lampadaires.length).toBeGreaterThan(4);
    for (const l of lampadaires) for (const c of lignesDe(chemins)) expect(plusProche(l, c.points).d).toBeGreaterThan(c.largeur / 2);
    expect(genererEclairages({ volumes: [], batiments: [], chemins: [chemin('p', 'piste', 3, [{ x: 0, z: 0 }, { x: 90, z: 0 }])] }).lampadaires).toEqual([]);
  });
});
