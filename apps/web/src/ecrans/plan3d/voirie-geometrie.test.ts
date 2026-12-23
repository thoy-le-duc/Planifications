/** T135 : la voirie en un maillage à couleurs par sommet (même programme graphique que le terrain) garde chaque boîte de ./voirie.ts : place, taille, couleur, ordre. */
import { Color } from 'three';
import { expect, it } from 'vitest';
import { ASPHALTE, GRAVIER } from './palette-3d.ts';
import { geometrieVoirie } from './Voirie3d.tsx';

it('T135 : deux boîtes, 12 triangles chacune, à leur place, tournées, à leur couleur, la plus haute en dernier', () => {
  const g = geometrieVoirie([
    { matiere: 'gravier', couleur: GRAVIER, boites: [{ x: 10, y: 0.01, z: -4, angle: Math.PI / 2, ex: 3, ey: 0.12, ez: 20 }] },
    { matiere: 'enrobe', couleur: ASPHALTE, boites: [{ x: 0, y: 0.025, z: 0, angle: 0, ex: 5, ey: 0.15, ez: 40 }] },
  ]);
  const [p, n, c] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('color')];
  expect([p.count, n.count, c.count]).toEqual([72, 72, 72]);
  const etendue = (de: number, lire: (i: number) => number): readonly [number, number] => {
    const v = Array.from({ length: 36 }, (_, i) => lire(de + i));
    return [Math.min(...v), Math.max(...v)];
  };
  const proche = (recu: readonly [number, number], voulu: readonly [number, number]): void => {
    expect(recu[0]).toBeCloseTo(voulu[0], 4);
    expect(recu[1]).toBeCloseTo(voulu[1], 4);
  };
  // Le chemin tourné d'un quart de tour : ses 20 m vont d'ouest en est.
  proche(etendue(0, (i) => p.getX(i)), [0, 20]);
  proche(etendue(0, (i) => p.getY(i)), [-0.05, 0.07]);
  proche(etendue(0, (i) => p.getZ(i)), [-5.5, -2.5]);
  proche(etendue(36, (i) => p.getX(i)), [-2.5, 2.5]);
  proche(etendue(36, (i) => p.getZ(i)), [-20, 20]);
  for (const [i, hex] of [[0, GRAVIER], [36, ASPHALTE]] as const) {
    const k = new Color(hex);
    expect(c.getX(i)).toBeCloseTo(k.r, 5);
    expect(c.getY(i)).toBeCloseTo(k.g, 5);
    expect(c.getZ(i)).toBeCloseTo(k.b, 5);
  }
  for (let i = 0; i < 72; i += 1) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
});
