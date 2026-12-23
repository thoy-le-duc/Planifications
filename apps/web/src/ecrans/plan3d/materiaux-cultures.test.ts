/** T122a (relecture) — les nuanceurs des cultures : aucun `smoothstep` à bornes inversées (indéfini en GLSL), aucun pixel rejeté (cher sur les puces à tuiles). */
import type { Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { materiauCouvert, materiauPlants, materiauTerre, uniformes } from './materiaux-cultures.ts';

const PASSAGES = ['common', 'beginnormal_vertex', 'begin_vertex', 'color_fragment', 'normal_fragment_begin'].map((n) => `#include <${n}>`).join('\n');
function source(m: Material): string {
  const s = { uniforms: {}, vertexShader: PASSAGES, fragmentShader: PASSAGES } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(s, undefined as unknown as WebGLRenderer);
  return s.vertexShader + s.fragmentShader;
}

describe('T122a : nuanceurs des cultures', () => {
  const u = uniformes();
  const tous = [materiauPlants(u, true), materiauCouvert(u, false).dessin, materiauCouvert(u, true).dessin, materiauCouvert(u, false).ombre, materiauTerre(false), materiauTerre(true)].map(source).join('\n');

  it('des bornes croissantes dans chaque smoothstep', () => {
    const bornes = [...tous.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)];
    expect(bornes.length).toBeGreaterThan(5);
    for (const [appel, a, b] of bornes) expect(Number(a), appel).toBeLessThan(Number(b));
  });

  it('aucun pixel rejeté', () => {
    expect(tous).not.toMatch(/\bdiscard\b/);
  });
});
