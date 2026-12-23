/**
 * T126b — une planche qui se vide ou s'occupe (changement de semaine) repeint sa terre sans refaire le terrain : prairie, sol, bords,
 * limites et occlusion restent ceux qu'ils sont, et le résultat est celui d'un terrain refait de zéro.
 */
import type { BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { coinsRectScene } from './scene.ts';
import { geometrieTerrain, repeindrePlanches, type ParametresTerrain } from './terrain-3d.ts';

const planche = (z: number, occupee: boolean) => ({ coins: coinsRectScene(0, z, 10, 1.2, 0), occupee });
const parametres = (etats: readonly boolean[]): ParametresTerrain => ({
  empreintes: [coinsRectScene(0, 0, 40, 30, 0)],
  epaisseur: 0.2,
  limites: [coinsRectScene(8, 0, 0.12, 20, 0)],
  planches: etats.map((occupee, i) => planche(i * 2 - 6, occupee)),
  batiments: [{ coins: coinsRectScene(15, 0, 4, 8, 0) }],
  occlusion: true,
  rayon: 60,
  centre: { x: 0, z: 0 },
});

describe('T126b : repeindrePlanches', () => {
  it('donne les couleurs d’un terrain refait de zéro, sans toucher aux positions', () => {
    const terrain = geometrieTerrain(parametres([false, false, true, true, false, true]));
    const positions = terrain.getAttribute('position');
    const couleurs = terrain.getAttribute('color');
    const version = (terrain.getAttribute('color') as BufferAttribute).version;
    const apres = [true, false, false, true, true, false];
    repeindrePlanches(terrain, apres);
    const refait = geometrieTerrain(parametres(apres));
    expect(terrain.getAttribute('position')).toBe(positions);
    expect(terrain.getAttribute('color')).toBe(couleurs);
    expect(Array.from(couleurs.array)).toEqual(Array.from(refait.getAttribute('color').array));
    expect((terrain.getAttribute('color') as BufferAttribute).version, 'les couleurs repartent à la carte graphique').toBeGreaterThan(version);
  });

  it('ne renvoie rien à la carte graphique quand aucune planche ne change d’état', () => {
    const terrain = geometrieTerrain(parametres([true, false]));
    const version = (terrain.getAttribute('color') as BufferAttribute).version;
    repeindrePlanches(terrain, [true, false]);
    expect((terrain.getAttribute('color') as BufferAttribute).version).toBe(version);
  });
});
