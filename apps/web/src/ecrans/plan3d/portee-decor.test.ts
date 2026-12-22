/**
 * T111 (relecture, point 4) : la brume, les ombres et la prairie vont jusqu'au décor (`porteeDe`), alors que le cadrage de départ reste sur la ferme
 * (T113) : les arbres et les surfaces n'entrent ni dans l'emprise ni dans les points à cadrer.
 */
import { describe, expect, it } from 'vitest';
import { empriseDe, pointsDeFerme, porteeDe } from './cadrage.ts';
import type { Scene } from './scene.ts';

const ferme: Scene = {
  semaine: 0,
  libelleSemaine: 'S1',
  socles: [{ id: 'z', nom: 'Z', x: 0, z: 0, largeur: 60, profondeur: 80, angle: 0, contour: null, placee: true, batimentId: null }],
  volumes: [],
  batiments: [],
};
const arbre = (x: number, z: number, rayon = 4) => ({ id: 'a', sorte: 'noyer', x, z, rayon, hauteur: 9 });

describe('T111 : portée de la brume et des ombres', () => {
  it('sans décor, ou décor dans la ferme : le rayon de la ferme (50 m)', () => {
    expect(porteeDe(ferme)).toBeCloseTo(50, 6);
    expect(porteeDe({ ...ferme, arbres: [arbre(10, 10)] })).toBeCloseTo(50, 6);
  });
  it('un arbre à 100 m : sa couronne comprise ; une surface : son coin le plus loin', () => {
    expect(porteeDe({ ...ferme, arbres: [arbre(0, 100)] })).toBeCloseTo(104, 6);
    expect(porteeDe({ ...ferme, surfaces: [{ id: 's', genre: 'bassin', contour: [{ x: 60, z: 80 }, { x: 0, z: 70 }, { x: 0, z: 0 }] }] })).toBeCloseTo(100, 6);
  });
  it('un arbre perdu à 3 km ne dilue pas les ombres : 3 rayons de ferme au plus', () => {
    expect(porteeDe({ ...ferme, arbres: [arbre(3000, 0)] })).toBeCloseTo(150, 6);
  });
  it('le cadrage de départ ne change pas', () => {
    const avec = { ...ferme, arbres: [arbre(0, 100)] };
    expect(empriseDe(avec)).toEqual(empriseDe(ferme));
    expect(pointsDeFerme(avec)).toEqual(pointsDeFerme(ferme));
  });
});
