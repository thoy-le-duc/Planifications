/**
 * T100 — la lumière de la scène suit la hauteur du soleil : teinte, intensité, ciel, et une nuit où la ferme reste lisible.
 */
import { describe, expect, it } from 'vitest';
import { SABLE, enTexte } from './palette-3d.ts';
import { COULEUR_NEUTRE } from './scene.ts';
import { lumiereDe, type Lumiere } from './lumiere.ts';

const MIDI = lumiereDe({ hauteurDeg: 60, azimutDeg: 180 });
const NUIT = lumiereDe({ hauteurDeg: -40, azimutDeg: 0 });

function rvb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lineaire = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (lin: readonly [number, number, number]): number => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
const encode = (l: number): number => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);

/**
 * Couleur vue d'une surface horizontale (planche, sol) sous cette lumière, comme la rend three en Lambert
 * (flat, sans correction de ton) : albédo × (ambiante + directionnelle · cos) / π, par canal, bornée à 1.
 */
function vue(albedo: string, l: Lumiere): [number, number, number] {
  const a = rvb(albedo).map(lineaire);
  const amb = rvb(l.ambiante.couleur).map((c) => lineaire(c) * l.ambiante.intensite);
  const cos = Math.max(0, l.directionnelle.position[1]);
  const dir = rvb(l.directionnelle.couleur).map((c) => lineaire(c) * l.directionnelle.intensite * cos);
  return [0, 1, 2].map((i) => Math.min(1, ((a[i] ?? 0) * ((amb[i] ?? 0) + (dir[i] ?? 0))) / Math.PI)) as [number, number, number];
}
const contraste = (a: readonly [number, number, number], b: readonly [number, number, number]): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
};

describe('lumiereDe', () => {
  it('midi : lumière blanche, aussi forte qu’avant (ambiante 1,6 et directe 1,8)', () => {
    expect(MIDI.nuit).toBe(false);
    expect(MIDI.directionnelle.couleur.toLowerCase()).toBe('#ffffff');
    expect(MIDI.directionnelle.intensite).toBeCloseTo(1.8, 1);
    expect(MIDI.ambiante.intensite).toBeCloseTo(1.6, 1);
  });

  it('la lumière vient de la position du soleil (x est, y haut, z sud) : plein sud à midi', () => {
    const [x, y, z] = lumiereDe({ hauteurDeg: 45, azimutDeg: 180 }).directionnelle.position;
    expect(Math.abs(x)).toBeLessThan(1e-6);
    expect(y).toBeCloseTo(Math.sin(Math.PI / 4), 5);
    expect(z).toBeCloseTo(Math.cos(Math.PI / 4), 5);
    const [xe, , ze] = lumiereDe({ hauteurDeg: 10, azimutDeg: 90 }).directionnelle.position;
    expect(xe).toBeGreaterThan(0.9);
    expect(Math.abs(ze)).toBeLessThan(1e-6);
  });

  it('au lever et au coucher la lumière est chaude (plus de rouge que de bleu) et plus faible qu’à midi', () => {
    const lever = lumiereDe({ hauteurDeg: 3, azimutDeg: 90 });
    const [r, , b] = rvb(lever.directionnelle.couleur);
    expect(r).toBeGreaterThan(b + 40);
    expect(lever.directionnelle.intensite).toBeLessThan(MIDI.directionnelle.intensite);
  });

  it('sous l’horizon : nuit, lumière bleutée et faible, pas de lumière directe', () => {
    expect(NUIT.nuit).toBe(true);
    const [r, , b] = rvb(NUIT.ambiante.couleur);
    expect(b).toBeGreaterThan(r);
    expect(NUIT.ambiante.intensite).toBeLessThan(MIDI.ambiante.intensite);
    expect(NUIT.directionnelle.intensite).toBe(0);
  });

  it('l’intensité varie sans saut avec la hauteur', () => {
    let avant = lumiereDe({ hauteurDeg: -20, azimutDeg: 0 });
    for (let h = -19.5; h <= 60; h += 0.5) {
      const l = lumiereDe({ hauteurDeg: h, azimutDeg: 0 });
      expect(Math.abs(l.directionnelle.intensite - avant.directionnelle.intensite)).toBeLessThan(0.25);
      expect(Math.abs(l.ambiante.intensite - avant.ambiante.intensite)).toBeLessThan(0.15);
      avant = l;
    }
  });

  it('ciel : dégradé de nuit, d’aube et de jour distincts, du plus sombre au plus clair', () => {
    const aube = lumiereDe({ hauteurDeg: -2, azimutDeg: 90 });
    const jour = MIDI;
    const lum = (hex: string): number => luminance(rvb(hex).map(lineaire) as [number, number, number]);
    expect(lum(NUIT.ciel.haut)).toBeLessThan(lum(aube.ciel.haut));
    expect(lum(aube.ciel.haut)).toBeLessThan(lum(jour.ciel.haut));
    expect(NUIT.ciel.haut).not.toBe(NUIT.ciel.bas);
    expect(lum(NUIT.ciel.haut)).toBeLessThan(0.02);
    expect(lum(jour.ciel.bas)).toBeGreaterThan(0.4);
    const [r, , b] = rvb(aube.ciel.bas);
    expect(r).toBeGreaterThan(b);
  });
});

describe('la nuit, la ferme reste lisible', () => {
  // T101 : le sol des zones est le sable des allées et les planches vides de la terre brune (la direction artistique inverse
  // l'ancien gris foncé / planche claire) : la planche se détache du sol sombre en sombre sur clair.
  const SOL = enTexte(SABLE);

  it('minuit : une planche (couleur neutre) garde un contraste d’au moins 2:1 avec le sol', () => {
    const planche = vue(COULEUR_NEUTRE, NUIT);
    const sol = vue(SOL, NUIT);
    expect(contraste(planche, sol)).toBeGreaterThanOrEqual(2);
  });

  it('minuit : le sol n’est pas noir (luminance perçue au moins 0,08)', () => {
    expect(luminance(vue(SOL, NUIT))).toBeGreaterThanOrEqual(0.08);
  });

  it('à midi le contraste est au moins aussi bon que la nuit (3:1)', () => {
    expect(contraste(vue(COULEUR_NEUTRE, MIDI), vue(SOL, MIDI))).toBeGreaterThanOrEqual(3);
    expect(encode(1)).toBeCloseTo(255, 6);
  });
});
