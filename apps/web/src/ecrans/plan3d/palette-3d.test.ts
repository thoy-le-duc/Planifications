/**
 * T101 — la palette « jeu de ferme » de la vue 3D : herbe tendre, terre brune (plus sombre quand la planche est occupée),
 * sable des allées. Les couleurs des familles (T27b) restent lisibles sur ce décor, de jour comme de nuit (contraste vérifié
 * sur les couleurs calculées, comme les rend la scène : albédo × lumière).
 */
import { describe, expect, it } from 'vitest';
import { FAMILLES } from '../../ui/jetons.ts';
import { COULEUR_NEUTRE } from './scene.ts';
import { lumiereDe } from './lumiere.ts';
import { GRAVIER, HERBE, HERBE_LOIN, SABLE, TERRE_FLANC, TERRE_OCCUPEE, TERRE_VIDE, contrasteVue, couleurVue, enTexte } from './palette-3d.ts';

const JOUR = lumiereDe({ hauteurDeg: 50, azimutDeg: 180 });
const MATIN = lumiereDe({ hauteurDeg: 8, azimutDeg: 100 });
const NUIT = lumiereDe({ hauteurDeg: -40, azimutDeg: 0 });
const canaux = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const luminance = (n: number): number => {
  const [r, g, b] = canaux(n).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('la palette « jeu de ferme »', () => {
  it('toutes les couleurs sont des nombres 0xRRGGBB', () => {
    for (const c of [HERBE, HERBE_LOIN, SABLE, GRAVIER, TERRE_VIDE, TERRE_OCCUPEE, TERRE_FLANC]) {
      expect(Number.isInteger(c)).toBe(true);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(0xffffff);
    }
  });

  it('l’herbe est verte et tendre : le vert domine, et elle est claire', () => {
    for (const c of [HERBE, HERBE_LOIN]) {
      const [r, g, b] = canaux(c);
      expect(g).toBeGreaterThan(r);
      expect(g).toBeGreaterThan(b + 40);
      expect(luminance(c)).toBeGreaterThan(0.2);
    }
  });

  it('la terre est brune (rouge > vert > bleu) et plus sombre quand la planche est occupée', () => {
    for (const c of [TERRE_VIDE, TERRE_OCCUPEE, TERRE_FLANC]) {
      const [r, g, b] = canaux(c);
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(b);
    }
    expect(luminance(TERRE_OCCUPEE)).toBeLessThan(luminance(TERRE_VIDE));
  });

  it('le sable et le gravier des allées sont clairs et chauds', () => {
    for (const c of [SABLE, GRAVIER]) {
      const [r, , b] = canaux(c);
      expect(r).toBeGreaterThan(b + 30);
      expect(luminance(c)).toBeGreaterThan(0.5);
    }
    expect(luminance(GRAVIER)).toBeGreaterThanOrEqual(luminance(SABLE));
  });

  it('la planche vide de la scène est la terre travaillée claire de la palette', () => {
    expect(COULEUR_NEUTRE.toLowerCase()).toBe(enTexte(TERRE_VIDE).toLowerCase());
    expect(enTexte(0x0a0b0c)).toBe('#0A0B0C');
  });
});

describe('lisibilité des couleurs des familles sur le décor', () => {
  const dessus = (l: typeof JOUR): { terre: ReturnType<typeof couleurVue>; sable: ReturnType<typeof couleurVue> } => ({
    terre: couleurVue(TERRE_OCCUPEE, l),
    sable: couleurVue(SABLE, l),
  });
  /** Une planche se détache de la terre qui l'entoure ou du sable de l'allée : le meilleur des deux contrastes. */
  const meilleur = (bande: string, l: typeof JOUR): number => {
    const v = couleurVue(Number.parseInt(bande.slice(1), 16), l);
    const { terre, sable } = dessus(l);
    return Math.max(contrasteVue(v, terre), contrasteVue(v, sable));
  };

  it('de jour : chaque famille a au moins 3:1 avec la terre ou le sable', () => {
    for (const [cle, f] of Object.entries(FAMILLES)) expect(meilleur(f.bande, JOUR), cle).toBeGreaterThanOrEqual(3);
  });

  it('au petit matin (soleil bas) : au moins 3:1 aussi', () => {
    for (const [cle, f] of Object.entries(FAMILLES)) expect(meilleur(f.bande, MATIN), cle).toBeGreaterThanOrEqual(3);
  });

  it('de nuit : chaque famille garde au moins 2:1 avec la terre ou le sable', () => {
    for (const [cle, f] of Object.entries(FAMILLES)) expect(meilleur(f.bande, NUIT), cle).toBeGreaterThanOrEqual(2);
  });

  it('la planche vide se détache du sable de l’allée, de jour (3:1) comme de nuit (2:1)', () => {
    expect(contrasteVue(couleurVue(TERRE_VIDE, JOUR), couleurVue(SABLE, JOUR))).toBeGreaterThanOrEqual(3);
    expect(contrasteVue(couleurVue(TERRE_VIDE, NUIT), couleurVue(SABLE, NUIT))).toBeGreaterThanOrEqual(2);
  });

  it('la terre occupée et la terre vide se distinguent encore (1,3:1 de jour)', () => {
    expect(contrasteVue(couleurVue(TERRE_VIDE, JOUR), couleurVue(TERRE_OCCUPEE, JOUR))).toBeGreaterThanOrEqual(1.3);
  });

  it('l’herbe se distingue du sable, de jour et de nuit', () => {
    expect(contrasteVue(couleurVue(HERBE, JOUR), couleurVue(SABLE, JOUR))).toBeGreaterThanOrEqual(1.1);
    expect(contrasteVue(couleurVue(HERBE, NUIT), couleurVue(SABLE, NUIT))).toBeGreaterThanOrEqual(1.1);
  });

  it('la nuit, le sable n’est pas noir (luminance perçue au moins 0,08) : la ferme reste lisible', () => {
    const [r, g, b] = couleurVue(SABLE, NUIT);
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeGreaterThanOrEqual(0.08);
  });
});
