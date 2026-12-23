/**
 * T126 — le coût de « Vue d'ensemble » : la vue d'arrivée se calcule au clic, avant le départ du vol. Chaque point de la ferme n'est projeté
 * qu'une fois par azimut essayé (compté par ses lectures, sans chronomètre), et les poses restent celles d'avant.
 */
import { describe, expect, it } from 'vitest';
import { meilleureVueDeFerme, type Point3 } from './cadrage.ts';

const coordonnees: Point3[] = [];
for (let i = 0; i < 40; i += 1) {
  for (let j = 0; j < 6; j += 1) {
    for (const y of [0, 0.3]) coordonnees.push({ x: i * 2.5 + j, y, z: j * 9 - i });
  }
}

/** Azimuts essayés : le préféré et les 16 autres. */
const AZIMUTS = 17;

function proche(obtenu: Point3, voulu: Point3): void {
  expect(obtenu.x).toBeCloseTo(voulu.x, 3);
  expect(obtenu.y).toBeCloseTo(voulu.y, 3);
  expect(obtenu.z).toBeCloseTo(voulu.z, 3);
}

describe('T126 : coût de meilleureVueDeFerme', () => {
  it('lit chaque point au plus 4 fois par azimut essayé', () => {
    let lectures = 0;
    const points = coordonnees.map((p) => ({
      get x() {
        lectures += 1;
        return p.x;
      },
      y: p.y,
      z: p.z,
    }));
    meilleureVueDeFerme(points, 40, 16 / 9, 0.7, { haut: 0.1, bas: 0.15 });
    expect(lectures / points.length).toBeLessThanOrEqual(4 * AZIMUTS);
  });

  it('rend les mêmes poses : écran large avec réserve, puis écran de téléphone', () => {
    const large = meilleureVueDeFerme(coordonnees, 40, 16 / 9, 0.7, { haut: 0.1, bas: 0.15 });
    const haut = meilleureVueDeFerme(coordonnees, 40, 9 / 16, 0.7);
    if (large === null || haut === null) throw new Error('vue nulle');
    expect(large.azimut).toBeCloseTo(0.7, 9);
    proche(large.pose.position, { x: 102.936, y: 70.542, z: 65.852 });
    proche(large.pose.cible, { x: 54.053, y: -5.339, z: 7.816 });
    proche(haut.pose.position, { x: 159.872, y: 102.047, z: -42.188 });
    proche(haut.pose.cible, { x: 58.456, y: -7.725, z: -0.18 });
  });
});
