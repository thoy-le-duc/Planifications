// @vitest-environment happy-dom
/**
 * T131, point 5 — la voirie ne scintille pas en vue rasante. À 300 m, avec un premier plan à 10 cm, le tampon de profondeur sur 24 bits
 * ne distingue plus 5 cm (300² / (0,1 × 2²⁴)) : les hauteurs des couches (5 mm à 2,5 cm) ne peuvent pas les départager. La voirie,
 * posée au sol, se dessine donc dans l'ordre de ses couches, sans écrire la profondeur, après le sol, et tirée vers la caméra.
 */
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CheminScene } from './scene.ts';
import { Voirie3d } from './Voirie3d.tsx';

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useMemo: <T,>(f: () => T): T => f(),
  useEffect: () => undefined,
  useLayoutEffect: () => undefined,
}));
vi.mock('@react-three/fiber', () => ({ useThree: () => () => undefined }));

const chemin: CheminScene = { id: 'c', nom: null, largeur: 4, epaisseur: 0.02, segments: [{ cx: 0, cz: 50, longueur: 100, angle: 0 }] };

const resolution = (distance: number, premierPlan: number): number => distance ** 2 / (premierPlan * 2 ** 24);

describe('T131 : la voirie en vue rasante', () => {
  it('témoin : les hauteurs seules ne suffisent pas au loin', () => {
    expect(resolution(300, 0.1)).toBeGreaterThan(0.025);
  });

  it('dessinée après le sol, dans l’ordre des couches, sans écrire la profondeur, tirée vers la caméra', () => {
    for (const belle of [false, true]) {
      const maillage = Voirie3d({ scene: { chemins: [chemin] }, belle }) as ReactElement<{ renderOrder?: number; children: ReactNode }>;
      expect(maillage.props.renderOrder ?? 0, 'après le sol').toBeGreaterThan(0);
      expect(maillage.props.renderOrder ?? 0, 'avant les bâches').toBeLessThan(1);
      const matiere = maillage.props.children;
      expect(isValidElement(matiere)).toBe(true);
      const p = (matiere as ReactElement<{ depthWrite?: boolean; polygonOffset?: boolean; polygonOffsetFactor?: number; polygonOffsetUnits?: number }>).props;
      expect(p.depthWrite).toBe(false);
      expect(p.polygonOffset).toBe(true);
      expect(p.polygonOffsetFactor ?? 0).toBeLessThan(0);
      expect(p.polygonOffsetUnits ?? 0).toBeLessThan(0);
    }
  });
});
