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
