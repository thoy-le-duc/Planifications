/**
 * T101 — les formes « jeu vidéo propre » : planche bombée, murs à fenêtres et porte, toit à deux pans ; et le ciel en dégradé.
 */
import { describe, expect, it } from 'vitest';
import { geometrieButte, geometrieMursBatis, geometrieToitJeu } from './formes-jeu.ts';
import { lumiereDe } from './lumiere.ts';
import { cielDe } from './palette-3d.ts';

const sommets = (g: ReturnType<typeof geometrieButte>): { x: number; y: number; z: number }[] => {
  const p = g.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i) }));
};

describe('la butte (planche)', () => {
  it('reste dans le cube unité, sans dessous, et son dessus est plus étroit que son pied (biseau)', () => {
    const s = sommets(geometrieButte());
    for (const v of s) for (const c of [v.x, v.y, v.z]) expect(Math.abs(c)).toBeLessThanOrEqual(0.5 + 1e-9);
    const dessus = s.filter((v) => Math.abs(v.y - 0.5) < 1e-6);
    const pied = s.filter((v) => Math.abs(v.y - 0.15) < 1e-6);
    expect(Math.max(...dessus.map((v) => v.z))).toBeLessThan(Math.max(...pied.map((v) => v.z)));
    expect(s.length / 3).toBeLessThanOrEqual(40);
  });

  it('toutes ses faces regardent vers l’extérieur ou le haut (aucune face vers le bas)', () => {
    const n = geometrieButte().getAttribute('normal');
    for (let i = 0; i < n.count; i += 1) expect(n.getY(i)).toBeGreaterThanOrEqual(-1e-6);
  });
});

describe('les murs à fenêtres', () => {
  it('portent des couleurs par sommet : des vitres sombres et du mur clair', () => {
    const g = geometrieMursBatis();
    const c = g.getAttribute('color');
    const valeurs = new Set(Array.from({ length: c.count }, (_, i) => Math.round(c.getX(i) * 100)));
    expect(valeurs.has(100)).toBe(true);
    expect(Math.min(...valeurs)).toBeLessThanOrEqual(35);
    expect(g.getAttribute('position').count / 3).toBeLessThan(400);
  });
});

describe('le toit', () => {
  it('a deux pans, un faîtage au-dessus des égouts, plus clair en haut', () => {
    const g = geometrieToitJeu();
    const p = g.getAttribute('position');
    const c = g.getAttribute('color');
    let haut = 0;
    let bas = 99;
    for (let i = 0; i < p.count; i += 1) {
      if (p.getY(i) > 0.5) haut = Math.max(haut, c.getX(i));
      else bas = Math.min(bas, c.getX(i));
    }
    expect(haut).toBeGreaterThan(bas);
  });
});

describe('le ciel', () => {
  it('de jour : trois arrêts, un horizon chaud ; la brume est la couleur de l’horizon', () => {
    const { css, brume } = cielDe(lumiereDe({ hauteurDeg: 40, azimutDeg: 180 }));
    expect(css.match(/#[0-9A-F]{6}/g)?.length).toBe(3);
    expect(css.endsWith(`${brume} 100%)`)).toBe(true);
    const r = Number.parseInt(brume.slice(1, 3), 16);
    const b = Number.parseInt(brume.slice(5, 7), 16);
    expect(r).toBeGreaterThan(b - 40);
  });
  it('de nuit : l’horizon reste sombre', () => {
    const { brume } = cielDe(lumiereDe({ hauteurDeg: -40, azimutDeg: 0 }));
    expect(Number.parseInt(brume.slice(1, 3), 16)).toBeLessThan(80);
  });
});
