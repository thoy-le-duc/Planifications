/**
 * T122b (règles 1 et 4) — on planifie de jour : la lumière d'ouverture est celle d'un beau jour, la même toute l'année ; le ciel a un
 * horizon qui suit la caméra.
 */
import { describe, expect, it } from 'vitest';
import { lumiereDe } from './lumiere.ts';
import { cielDe } from './palette-3d.ts';
import { SOLEIL_DU_JOUR, horizonEcran } from './soleil-3d.ts';

describe('la lumière du jour', () => {
  it('un soleil franc, assez bas pour de vraies ombres, venu du sud ; ce n’est pas la nuit', () => {
    expect(SOLEIL_DU_JOUR.hauteurDeg).toBeGreaterThanOrEqual(30);
    expect(SOLEIL_DU_JOUR.hauteurDeg).toBeLessThanOrEqual(55);
    expect(SOLEIL_DU_JOUR.azimutDeg).toBeGreaterThan(90);
    expect(SOLEIL_DU_JOUR.azimutDeg).toBeLessThan(270);
    const l = lumiereDe(SOLEIL_DU_JOUR);
    expect(l.nuit).toBe(false);
    expect(l.directionnelle.intensite).toBeCloseTo(1.8, 1);
  });
});

describe('le ciel et son horizon', () => {
  it('l’horizon est à mi-hauteur quand la caméra regarde droit devant, au-dessus de l’écran quand elle plonge', () => {
    expect(horizonEcran({ y: 2 }, { y: 2 }, 50, 40)).toBeCloseTo(0.5, 5);
    // Caméra 10 m plus haut que ce qu'elle regarde à 50 m : l'horizon monte (une part plus petite de la hauteur).
    const h = horizonEcran({ y: 12 }, { y: 2 }, 50, 40);
    expect(h).toBeLessThan(0.5);
    expect(h).toBeGreaterThan(0);
    // Plongée de 60 degrés : l'horizon sort par le haut.
    expect(horizonEcran({ y: 50 }, { y: 0 }, 50 / Math.tan(Math.PI / 3), 40)).toBeLessThan(0);
  });

  it('le dégradé est accroché à l’horizon (variable de la feuille de style), et la brume est la couleur de l’horizon', () => {
    const c = cielDe(lumiereDe(SOLEIL_DU_JOUR));
    expect(c.css).toContain('var(--horizon');
    expect(c.css).toContain(c.brume);
  });
});
