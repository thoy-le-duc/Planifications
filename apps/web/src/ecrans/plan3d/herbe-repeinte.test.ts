/**
 * T141 — au changement de saison, l'herbe se repeint dans la tâche qui affiche la nouvelle semaine : recalculer le bruit et les mélanges
 * de chacun de ses sommets coûtait 7,5 ms en médiane (16 au pire) au processeur ralenti ×4. La repeinte doit coûter bien moins que ce
 * recalcul, et donner exactement les mêmes couleurs.
 *
 * La borne est relative (repeinte contre recalcul, sur la même machine, le meilleur de plusieurs lots) : elle ne dépend ni de la vitesse
 * de la machine ni de sa charge.
 */
import { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { geometrieTerrain, herbeA, repeindreHerbe, type Saison } from './terrain-3d.ts';
import { coinsRectScene } from './scene.ts';

const RAYON = 60;
const SAISONS: readonly Saison[] = ['printemps', 'ete', 'automne', 'hiver'];
/** La hauteur de la prairie et la portée de ses anneaux, en rayons de ferme (terrain-3d.ts). */
const Y_PRAIRIE = -0.03;
const ETENDUE_PRAIRIE = 6;

const terrain = (): BufferGeometry =>
  geometrieTerrain({ empreintes: [coinsRectScene(0, 0, 40, 30, 0)], epaisseur: 0.2, limites: [], planches: [], batiments: [], occlusion: false, rayon: RAYON, centre: { x: 0, z: 0 } });

/** Les sommets de la prairie : leur place dans le tampon et ce qui fixe leur couleur. */
function prairie(g: BufferGeometry): { readonly i: number; readonly x: number; readonly z: number; readonly distance: number }[] {
  const p = g.getAttribute('position');
  const sommets = [];
  for (let i = 0; i < p.count; i += 1) {
    if (Math.abs(p.getY(i) - Y_PRAIRIE) > 1e-6) continue;
    const [x, z] = [p.getX(i), p.getZ(i)];
    sommets.push({ i, x, z, distance: Math.hypot(x, z) / (RAYON * ETENDUE_PRAIRIE) });
  }
  return sommets;
}

describe('T141 : repeindreHerbe', () => {
  it('donne, à chaque saison, la couleur de herbeA en chaque sommet de la prairie', () => {
    const g = terrain();
    const sommets = prairie(g);
    expect(sommets.length).toBeGreaterThan(1500);
    const couleurs = g.getAttribute('color');
    for (const saison of [...SAISONS.slice(1), 'printemps' as const]) {
      repeindreHerbe(g, saison);
      let ecart = 0;
      for (const s of sommets) {
        // Les positions sont en simple précision : la couleur attendue se compare à un dix-millième près.
        const c = herbeA(s.x, s.z, RAYON * 0.6, s.distance, saison);
        ecart = Math.max(ecart, Math.abs(couleurs.getX(s.i) - c.r), Math.abs(couleurs.getY(s.i) - c.g), Math.abs(couleurs.getZ(s.i) - c.b));
      }
      expect(ecart, saison).toBeLessThan(1e-4);
    }
  });

  it('coûte au plus un cinquième du recalcul des couleurs de ses sommets', () => {
    const g = terrain();
    const sommets = prairie(g);
    const tampon = new Float32Array(sommets.length * 3);
    /** Une repeinte par saison, quatre fois de suite ; rend le meilleur temps de plusieurs lots. */
    const meilleur = (lot: (saison: Saison) => void): number => {
      let m = Number.POSITIVE_INFINITY;
      for (let essai = 0; essai < 15; essai += 1) {
        const debut = performance.now();
        for (let k = 0; k < 4; k += 1) for (const saison of SAISONS) lot(saison);
        m = Math.min(m, performance.now() - debut);
      }
      return m;
    };
    const recalcul = meilleur((saison) => {
      sommets.forEach((s, k) => {
        const c = herbeA(s.x, s.z, RAYON * 0.6, s.distance, saison);
        tampon.set([c.r, c.g, c.b], k * 3);
      });
    });
    const repeinte = meilleur((saison) => {
      repeindreHerbe(g, saison);
    });
    expect(repeinte / recalcul, `repeinte ${(repeinte / 16).toFixed(3)} ms, recalcul ${(recalcul / 16).toFixed(3)} ms par saison`).toBeLessThan(0.2);
  });
});

/**
 * Couleurs (linéaires) relevées avec le terrain-3d.ts de main avant T141 (85d1ce82), sur le terrain ci-dessus : herbeA partage désormais
 * le code de la repeinte, la comparer à elle ne figerait pas le rendu. Chaque ligne : le sommet, sa hauteur, puis sa couleur à chaque saison.
 */
const Y_BORD = -0.012;
const REFERENCES: readonly (readonly [sommet: number, y: number, couleurs: Readonly<Record<Saison, readonly [number, number, number]>>])[] = [
  [30, Y_PRAIRIE, { printemps: [0.15896, 0.25415, 0.08022], ete: [0.21223, 0.27468, 0.08022], automne: [0.16203, 0.22323, 0.06848], hiver: [0.13843, 0.19462, 0.09306] }],
  [131, Y_PRAIRIE, { printemps: [0.19819, 0.29841, 0.10302], ete: [0.25463, 0.31209, 0.09699], automne: [0.20567, 0.26252, 0.08597], hiver: [0.16759, 0.22511, 0.11099] }],
  [530, Y_PRAIRIE, { printemps: [0.34067, 0.41011, 0.16904], ete: [0.39944, 0.41892, 0.16339], automne: [0.3492, 0.36626, 0.14528], hiver: [0.27795, 0.31781, 0.17308] }],
  [1007, Y_PRAIRIE, { printemps: [0.35686, 0.44126, 0.17922], ete: [0.42085, 0.44846, 0.1732], automne: [0.37154, 0.39766, 0.16142], hiver: [0.29203, 0.34607, 0.19184] }],
  [1530, Y_PRAIRIE, { printemps: [0.3332, 0.42231, 0.17116], ete: [0.3997, 0.43291, 0.16465], automne: [0.35212, 0.38417, 0.1535], hiver: [0.27783, 0.3341, 0.18232] }],
  [1865, Y_PRAIRIE, { printemps: [0.27365, 0.35156, 0.15218], ete: [0.34012, 0.37236, 0.15016], automne: [0.2987, 0.32815, 0.1314], hiver: [0.2516, 0.29449, 0.15207] }],
  [1868, Y_BORD, { printemps: [0.42327, 0.41254, 0.19462], ete: [0.46778, 0.43415, 0.20156], automne: [0.41254, 0.37124, 0.16203], hiver: [0.34191, 0.33245, 0.18782] }],
  [1870, Y_BORD, { printemps: [0.42327, 0.41254, 0.19462], ete: [0.46778, 0.43415, 0.20156], automne: [0.41254, 0.37124, 0.16203], hiver: [0.34191, 0.33245, 0.18782] }],
  [1882, Y_BORD, { printemps: [0.22528, 0.32761, 0.11691], ete: [0.28594, 0.33819, 0.10834], automne: [0.2368, 0.28877, 0.09729], hiver: [0.18783, 0.24466, 0.12311] }],
  [1889, Y_BORD, { printemps: [0.22528, 0.32761, 0.11691], ete: [0.28594, 0.33819, 0.10834], automne: [0.2368, 0.28877, 0.09729], hiver: [0.18783, 0.24466, 0.12311] }],
];

describe('T141 : le rendu de main est gardé', () => {
  it('à la pose puis à chaque saison, les sommets de la prairie et du bord des zones ont les couleurs d’avant', () => {
    const g = terrain();
    const positions = g.getAttribute('position');
    const couleurs = g.getAttribute('color');
    for (const saison of [...SAISONS, 'printemps' as const]) {
      repeindreHerbe(g, saison);
      for (const [i, y, attendues] of REFERENCES) {
        expect(positions.getY(i), `sommet ${String(i)}`).toBeCloseTo(y, 6);
        [couleurs.getX(i), couleurs.getY(i), couleurs.getZ(i)].forEach((v, k) => {
          expect(v, `sommet ${String(i)}, ${saison}`).toBeCloseTo(attendues[saison][k] ?? Number.NaN, 4);
        });
      }
    }
  });
});
