/**
 * T164 — les trois tons de chaque famille (prévu, pousse, récolte), mélanges de sa couleur avec la surface : le nom de
 * la culture, en encre, se lit sur chacun (contraste AA, 4,5:1), en clair comme en sombre.
 */
import { describe, expect, it } from 'vitest';
import { COULEURS, COULEURS_SOMBRES, FAMILLES, FAMILLES_SOMBRES, TONS, TONS_SOMBRES, variablesCss } from './jetons.ts';

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** color-mix(in srgb, bande part%, surface). */
const melange = (bande: string, surface: string, part: number): number[] => rgb(bande).map((c, i) => (c * part + (rgb(surface)[i] ?? 0) * (100 - part)) / 100);
const luminance = (c: number[]): number => {
  const [r, v, b] = c.map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r ?? 0) + 0.7152 * (v ?? 0) + 0.0722 * (b ?? 0);
};
const contraste = (a: number[], b: number[]): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
};

describe.each([
  ['clair', COULEURS, FAMILLES, TONS],
  ['sombre', COULEURS_SOMBRES, FAMILLES_SOMBRES, TONS_SOMBRES],
] as const)('T164 : tons des familles, thème %s', (_nom, couleurs, familles, tons) => {
  it('trois tons distincts, du plus pâle au plus plein', () => {
    expect(tons.prevu).toBeLessThan(tons.pousse);
    expect(tons.pousse).toBeLessThan(tons.recolte);
  });

  it.each(Object.entries(familles))('%s : encre lisible sur prévu, pousse et récolte', (_famille, f) => {
    for (const [ton, part] of Object.entries(tons)) {
      expect(contraste(rgb(couleurs.encre), melange(f.bande, couleurs.surface, part)), ton).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it('les tons sont des variables CSS, redéfinies en sombre', () => {
  const css = variablesCss();
  expect(css).toContain(`--ton-recolte:${String(TONS.recolte)}%`);
  expect(css).toContain(`--ton-recolte:${String(TONS_SOMBRES.recolte)}%`);
});
