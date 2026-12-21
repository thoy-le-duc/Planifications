/**
 * T118 (règle 3) — les modèles des véhicules : bornés (téléphone), à l'échelle des dimensions déclarées, en couleurs par sommet,
 * sans sommet invalide ; l'avant est +z, le sol y = 0.
 */
import { describe, expect, it } from 'vitest';
import { DIMENSIONS_VEHICULES } from './circulation.ts';
import { geometrieHalo, geometrieTracteur, geometrieVoiture } from './formes-vehicules.ts';

const boite = (g: ReturnType<typeof geometrieVoiture>) => {
  g.computeBoundingBox();
  const b = g.boundingBox;
  if (b === null) throw new Error('boîte absente');
  return b;
};

describe('T118 : modèles des véhicules', () => {
  it.each([
    ['tracteur', geometrieTracteur] as const,
    ['voiture', geometrieVoiture] as const,
  ])('%s : à ses dimensions, au sol, borné à 800 triangles, sans valeur invalide', (sorte, fabrique) => {
    const g = fabrique();
    const d = DIMENSIONS_VEHICULES[sorte];
    const b = boite(g);
    expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
    expect(b.min.y).toBeLessThan(0.05);
    expect(b.max.y).toBeCloseTo(d.hauteur, 1);
    expect(b.max.z - b.min.z).toBeGreaterThan(d.longueur * 0.9);
    expect(b.max.z - b.min.z).toBeLessThan(d.longueur * 1.15);
    expect(b.max.x - b.min.x).toBeGreaterThan(d.largeur * 0.9);
    expect(b.max.x - b.min.x).toBeLessThan(d.largeur * 1.25);
    const n = g.getAttribute('position').count;
    expect(n % 3).toBe(0);
    expect(n / 3).toBeLessThanOrEqual(800);
    expect(g.getAttribute('color').count).toBe(n);
    expect([...g.getAttribute('position').array].every(Number.isFinite)).toBe(true);
    expect([...g.getAttribute('normal').array].every(Number.isFinite)).toBe(true);
  });

  it('T118 (relecture) : modèles légers (tracteur ≤ 260 triangles, voiture ≤ 190), agrandis ×1,4 par rapport à T118 initial', () => {
    expect(geometrieTracteur().getAttribute('position').count / 3).toBeLessThanOrEqual(260);
    expect(geometrieVoiture().getAttribute('position').count / 3).toBeLessThanOrEqual(190);
    const t = boite(geometrieTracteur());
    expect(t.max.x - t.min.x).toBeGreaterThanOrEqual(2.4);
    const v = boite(geometrieVoiture());
    expect(v.max.z - v.min.z).toBeGreaterThanOrEqual(5.4);
  });

  it('le halo : un carré unité avec ses coordonnées de texture', () => {
    const g = geometrieHalo();
    expect(g.getAttribute('position').count).toBe(6);
    expect(g.getAttribute('uv').count).toBe(6);
  });
});
