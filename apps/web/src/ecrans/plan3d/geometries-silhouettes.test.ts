/**
 * Tests d'acceptation T122a (règles 3, 6 et 7) : les géométries des silhouettes, produites par le code, une par silhouette et par
 * qualité, partagées par toutes les instances. three seul, sans navigateur ni WebGL.
 */
import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { geometrieSilhouette, mesureSilhouette, ouverture, PARTIE, TRIANGLES_SILHOUETTE_MAX } from './geometries-silhouettes.ts';
import { SILHOUETTES, type Silhouette } from './silhouettes.ts';

const triangles = (g: BufferGeometry): number => (g.index?.count ?? g.getAttribute('position').count) / 3;
function parties(g: BufferGeometry): Set<number> {
  const p = g.getAttribute('partie');
  return new Set(Array.from({ length: p.count }, (_, i) => p.getX(i)));
}

describe.each(SILHOUETTES)('T122a : géométrie « %s »', (s) => {
  const belle = geometrieSilhouette(s, 'belle');
  const champ = geometrieSilhouette(s, 'champ');

  it('des nombres finis, des normales unitaires, un feuillage', () => {
    for (const g of [belle, champ]) {
      for (const nom of ['position', 'normal', 'teinte', 'ancre', 'partie']) expect(Array.from(g.getAttribute(nom).array).every(Number.isFinite), nom).toBe(true);
      const n = g.getAttribute('normal');
      for (let i = 0; i < n.count; i += 1) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
      expect(parties(g).has(PARTIE.feuille)).toBe(true);
    }
  });

  it('« Champ » est plus légère que « Belle », toutes deux sous leur plafond', () => {
    expect(triangles(champ)).toBeLessThan(triangles(belle));
    expect(triangles(belle)).toBeLessThanOrEqual(TRIANGLES_SILHOUETTE_MAX.belle);
    expect(triangles(champ)).toBeLessThanOrEqual(TRIANGLES_SILHOUETTE_MAX.champ);
  });

  it('refaite, elle est identique (aucun hasard)', () => {
    expect(Array.from(geometrieSilhouette(s, 'belle').getAttribute('position').array)).toEqual(Array.from(belle.getAttribute('position').array));
  });
});

describe('T122a : ce qui se récolte se voit', () => {
  const PORTENT: readonly Silhouette[] = ['tomate', 'concombre', 'courgette', 'fraisier', 'carotte', 'racine', 'chou', 'oignon', 'pivoine', 'kiwi'];
  it.each(PORTENT)('« %s » porte son fruit, sa racine ou sa fleur dans les deux qualités', (s) => {
    for (const q of ['belle', 'champ'] as const) expect(parties(geometrieSilhouette(s, q)).has(PARTIE.fruit)).toBe(true);
  });
});

describe('T122a : une pérenne au repos n’a plus de feuilles', () => {
  it.each(['belle', 'champ'] as const)('kiwi, « %s » : à croissance nulle, le tronc et les bras seulement', (q) => {
    const partie = geometrieSilhouette('kiwi', q).getAttribute('partie');
    let bois = 0;
    for (let i = 0; i < partie.count; i += 1) {
      if (partie.getX(i) === PARTIE.bois) bois += 1;
      else expect(ouverture(partie.getY(i), 0)).toBe(0);
    }
    expect(bois).toBeGreaterThan(0);
  });

  it('en pleine végétation, tout est ouvert ; un jeune plant a déjà ses premières feuilles', () => {
    for (const s of SILHOUETTES) {
      const partie = geometrieSilhouette(s, 'belle').getAttribute('partie');
      for (let i = 0; i < partie.count; i += 1) expect(ouverture(partie.getY(i), 1), s).toBe(1);
    }
    expect(ouverture(0, 0.05)).toBeGreaterThan(0.9);
  });
});

describe('T122a : carotte, oignon et radis ne se confondent pas', () => {
  /** Étalement (rayon) et hauteur moyens du feuillage, dans le gabarit. */
  function port(s: Silhouette): { rayon: number; haut: number } {
    const g = geometrieSilhouette(s, 'belle');
    const [p, a, k] = [g.getAttribute('position'), g.getAttribute('ancre'), g.getAttribute('partie')];
    let rayon = 0;
    let haut = 0;
    let n = 0;
    for (let i = 0; i < p.count; i += 1) {
      if (k.getX(i) !== PARTIE.feuille) continue;
      rayon += Math.hypot(p.getX(i) + a.getX(i), p.getZ(i) + a.getZ(i));
      haut += p.getY(i) + a.getY(i);
      n += 1;
    }
    return { rayon: rayon / n, haut: haut / n };
  }
  it('radis : des feuilles basses et étalées ; oignon : des tubes dressés ; carotte : un panache plus fourni', () => {
    const [radis, oignon] = [port('racine'), port('oignon')];
    expect(radis.haut / radis.rayon).toBeLessThan(1.4);
    expect(oignon.haut / oignon.rayon).toBeGreaterThan(2.5);
    expect(mesureSilhouette('carotte', 'belle').triangles).toBeGreaterThan(mesureSilhouette('oignon', 'belle').triangles);
  });
});
