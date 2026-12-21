/**
 * T118 (direction artistique « jeu vidéo propre ») — les modèles des véhicules décoratifs : un tracteur (cabine vitrée, grandes
 * roues arrière, petit capot) et une voiture (caisse basse, habitacle vitré, quatre roues). Une géométrie par modèle, en couleurs par
 * sommet : la carrosserie est blanche (la teinte de l'instance la colore), les roues, vitres et pièces fixes gardent leur couleur.
 * L'avant du modèle est +z, le sol y = 0. Plus le cube des éclairages et le halo (un carré, face à la caméra par le matériau).
 * Pur (three seulement pour la géométrie) : se teste sous Node.
 */
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { DIMENSIONS_VEHICULES } from './circulation.ts';

type V3 = readonly [number, number, number];
type RVB = readonly [number, number, number];

const CARROSSERIE: RVB = [1, 1, 1];
const PNEU: RVB = [0.09, 0.09, 0.1];
const JANTE: RVB = [0.85, 0.85, 0.82];
const VITRE: RVB = [0.28, 0.42, 0.55];
const SOMBRE: RVB = [0.2, 0.21, 0.23];
const METAL: RVB = [0.62, 0.64, 0.68];

class Constructeur {
  readonly positions: number[] = [];
  readonly couleurs: number[] = [];
  triangle(a: V3, b: V3, c: V3, couleur: RVB): void {
    for (const p of [a, b, c]) {
      this.positions.push(...p);
      this.couleurs.push(...couleur);
    }
  }
  /** Un quadrilatère a, b, c, d (sens direct vu de l'extérieur). */
  quad(a: V3, b: V3, c: V3, d: V3, couleur: RVB): void {
    this.triangle(a, b, c, couleur);
    this.triangle(a, c, d, couleur);
  }
  /**
   * Un bloc : centre (x, z), base y0 à y1, demi-largeur `hx` ; le dessus peut être rétréci en z (pare-brise et lunette inclinés :
   * `avant` et `arriere` sont les décalages z du dessus par rapport au dessous, vers l'intérieur si positifs).
   */
  bloc(cx: number, cz: number, y0: number, y1: number, largeur: number, longueur: number, couleur: RVB, avant = 0, arriere = 0, cotes: RVB = couleur): void {
    const hx = largeur / 2;
    const hz = longueur / 2;
    const b: readonly [V3, V3, V3, V3] = [[cx - hx, y0, cz - hz], [cx + hx, y0, cz - hz], [cx + hx, y0, cz + hz], [cx - hx, y0, cz + hz]];
    const h: readonly [V3, V3, V3, V3] = [[cx - hx, y1, cz - hz + arriere], [cx + hx, y1, cz - hz + arriere], [cx + hx, y1, cz + hz - avant], [cx - hx, y1, cz + hz - avant]];
    this.quad(h[3], h[2], h[1], h[0], couleur); // dessus
    this.quad(b[3], b[2], h[2], h[3], couleur); // avant (+z)
    this.quad(b[1], b[0], h[0], h[1], couleur); // arrière (−z)
    this.quad(b[2], b[1], h[1], h[2], cotes); // flanc +x
    this.quad(b[0], b[3], h[3], h[0], cotes); // flanc −x
  }
  /** Un cylindre d'axe x (une roue) : centre, rayon, largeur, n facettes. */
  roue(cx: number, cy: number, cz: number, rayon: number, largeur: number, pneu: RVB, jante: RVB, n = 10): void {
    const x0 = cx - largeur / 2;
    const x1 = cx + largeur / 2;
    const pt = (x: number, k: number, r: number): V3 => [x, cy + r * Math.sin((k / n) * 2 * Math.PI), cz + r * Math.cos((k / n) * 2 * Math.PI)];
    for (let k = 0; k < n; k += 1) {
      this.quad(pt(x0, k, rayon), pt(x0, k + 1, rayon), pt(x1, k + 1, rayon), pt(x1, k, rayon), pneu);
      // Flanc extérieur : jante plus claire, plus petite.
      this.triangle([x1, cy, cz], pt(x1 + 0.001, k, rayon * 0.62), pt(x1 + 0.001, k + 1, rayon * 0.62), jante);
      this.triangle([x0, cy, cz], pt(x0 - 0.001, k + 1, rayon * 0.62), pt(x0 - 0.001, k, rayon * 0.62), jante);
      this.quad(pt(x1, k, rayon), pt(x1, k + 1, rayon), pt(x1 + 0.001, k + 1, rayon * 0.62), pt(x1 + 0.001, k, rayon * 0.62), pneu);
      this.quad(pt(x0, k + 1, rayon), pt(x0, k, rayon), pt(x0 - 0.001, k, rayon * 0.62), pt(x0 - 0.001, k + 1, rayon * 0.62), pneu);
    }
  }
  geometrie(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.couleurs, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Le tracteur : capot court devant, cabine vitrée à toit plat, grandes roues arrière, petites roues avant. */
export function geometrieTracteur(): BufferGeometry {
  const c = new Constructeur();
  const d = DIMENSIONS_VEHICULES.tracteur;
  const h = d.longueur / 2;
  // Châssis et capot (carrosserie), calandre sombre, échappement.
  c.bloc(0, h * 0.42, 0.55, 1.35, 1.15, h * 1.15, CARROSSERIE);
  c.bloc(0, h * 0.42 + h * 0.575, 0.7, 1.15, 0.7, 0.06, SOMBRE);
  c.bloc(-0.35, h * 0.62, 1.35, 2.0, 0.12, 0.12, METAL);
  c.bloc(0, -0.15, 0.5, 0.78, 1.5, 2.0, CARROSSERIE);
  // Cabine : montants et toit blancs, vitres autour.
  c.bloc(0, -0.45, 0.78, 2.2, 1.45, 1.35, VITRE, 0, 0, VITRE);
  c.bloc(0, -0.45, 2.2, 2.5, 1.65, 1.6, CARROSSERIE);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.bloc(sx * 0.7, -0.45 + sz * 0.62, 0.78, 2.2, 0.1, 0.1, CARROSSERIE);
  // Roues : grandes à l'arrière, petites à l'avant.
  for (const sx of [-1, 1]) {
    c.roue(sx * 0.92, 0.78, -0.8, 0.78, 0.46, PNEU, JANTE, 12);
    c.roue(sx * 0.7, 0.42, h * 0.78, 0.42, 0.28, PNEU, JANTE, 10);
  }
  return c.geometrie();
}

/** La voiture : caisse basse, habitacle vitré au toit blanc, quatre roues. */
export function geometrieVoiture(): BufferGeometry {
  const c = new Constructeur();
  const d = DIMENSIONS_VEHICULES.voiture;
  const h = d.longueur / 2;
  c.bloc(0, 0, 0.3, 0.95, d.largeur, d.longueur, CARROSSERIE);
  // Habitacle : vitres, pare-brise et lunette inclinés ; toit blanc par-dessus.
  c.bloc(0, -0.1, 0.95, 1.38, d.largeur - 0.16, d.longueur * 0.5, VITRE, 0.5, 0.42);
  c.bloc(0, -0.1, 1.372, 1.45, d.largeur - 0.3, d.longueur * 0.5 - 0.92, CARROSSERIE, 0, 0);
  // Pare-chocs sombres.
  c.bloc(0, h - 0.04, 0.3, 0.55, d.largeur + 0.04, 0.12, SOMBRE);
  c.bloc(0, -h + 0.04, 0.3, 0.55, d.largeur + 0.04, 0.12, SOMBRE);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.roue(sx * (d.largeur / 2 - 0.1), 0.36, sz * h * 0.62, 0.36, 0.26, PNEU, JANTE, 10);
  return c.geometrie();
}

/** Un carré unité dans le plan xy, face +z, avec ses coordonnées de texture : le halo (le matériau le tourne vers la caméra). */
export function geometrieHalo(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return g;
}
