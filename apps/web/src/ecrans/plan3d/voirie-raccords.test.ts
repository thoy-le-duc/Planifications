/** T133 : ce qui se raccorde se voit raccordé, et reste rapide sur un grand réseau. Ferme fictive, repère de la scène. */
import { describe, expect, it } from 'vitest';
import { genererCirculation } from './circulation.ts';
import { el, lignesDe } from './reseau-chemins.ts';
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
  it('les 3 m se comptent depuis le bord : arrêté à 2,5 m du bord d’une route de 6 m, le gravier va jusqu’à l’axe, sans trou ; à 3,5 m, non', () => {
    for (const x0 of [2, 3, 5.5]) expect(longueurGravier(x0), String(x0)).toBeCloseTo(60, 6);
    for (const x0 of [6.5, 12]) expect(longueurGravier(x0), String(x0)).toBeCloseTo(60 - x0, 6);
  });
  it('arrêté à 2,5 m du bord de la route : une voiture va au magasin et un tracteur roule', () => {
    const bat = (id: string, type: 'magasin' | 'hangar', x: number, z: number) => ({ id, nom: id, type, x, z, largeur: 10, profondeur: 10, angle: 0 });
    const c = genererCirculation({ socles: [], volumes: [], batiments: [bat('m', 'magasin', 60, 14), bat('h', 'hangar', 30, -12)], chemins: [ROUTE, chemin('a', 'chemin', 4, [{ x: 5.5, z: 0 }, { x: 70, z: 0 }])] }, 'g');
    expect(c.vehicules.some((v) => v.versMagasin)).toBe(true);
    expect(c.vehicules.some((v) => v.sorte === 'tracteur')).toBe(true);
  });

  it('200 chemins croisés (10 000 croisements), 12 bâtiments : moins de 50 ms, tracteurs compris', () => {
    const chemins = Array.from({ length: 100 }, (_, i) => i * 10).flatMap((d, i) => [
      chemin(`h${String(i)}`, 'chemin', 3, [{ x: -5, z: d }, { x: 995, z: d }]),
      chemin(`v${String(i)}`, 'chemin', 3, [{ x: d, z: -5 }, { x: d, z: 995 }]),
    ]);
    const batiments = Array.from({ length: 12 }, (_, i) => ({ id: `b${String(i)}`, nom: `b${String(i)}`, type: i === 0 ? ('magasin' as const) : ('hangar' as const), x: 45 + (i % 4) * 300, z: 45 + Math.floor(i / 4) * 400, largeur: 4, profondeur: 4, angle: 0 }));
    // Le meilleur de 25 : code chaud, et la machine de test peut être occupée ; le calcul, lui, ne change pas.
    let meilleur = Infinity;
    let vehicules = 0;
    for (let k = 0; k < 25; k += 1) {
      const t0 = performance.now();
      vehicules = genererCirculation({ socles: [], volumes: [], batiments, chemins }, 'g').vehicules.length;
      meilleur = Math.min(meilleur, performance.now() - t0);
    }
    expect(vehicules).toBeGreaterThanOrEqual(4);
    expect(meilleur).toBeLessThan(50);
  });
});
