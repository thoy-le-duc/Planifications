/**
 * T101 — la palette « jeu de ferme » de la vue 3D : couleurs franches mais douces, herbe tendre, terre brune, sable des allées.
 * Aucune texture : des aplats et des dégradés par sommet. Les couleurs sont des nombres 0xRRGGBB (teintes physiques de la
 * scène, pas des jetons de l'interface). Les familles de cultures (T27b) gardent leurs couleurs : c'est le décor qui s'efface
 * derrière elles (contrastes vérifiés par palette-3d.test.ts, de jour comme de nuit).
 *
 * Terre sombre sous une planche occupée, plus claire quand elle est vide : une terre fraîche et nue sèche en clair. Le sol des
 * zones est du sable (les allées entre les planches) ; la terre n'apparaît qu'en liseré autour de chaque planche, ce qui
 * dessine son contour de loin.
 */
import type { Lumiere } from './lumiere.ts';

/** Herbe près de la ferme, et herbe lointaine (plus froide, plus sombre) : la prairie passe de l'une à l'autre. */
export const HERBE = 0x8fcb6a;
export const HERBE_LOIN = 0x6fae5b;
/** Sol des zones et allées : sable chaud ; gravier clair des chemins et des limites de bandes. */
export const SABLE = 0xeadcb2;
export const GRAVIER = 0xf3ebd0;
/** Terre travaillée : claire sous une planche vide, sombre sous une planche occupée ; flancs des zones. */
export const TERRE_VIDE = 0x8a6544;
export const TERRE_OCCUPEE = 0x4a3424;
export const TERRE_FLANC = 0x5e432e;
/** Reflet du sol dans la lumière d'ambiance (hémisphère) : un brun chaud qui réchauffe les faces tournées vers le bas. */
export const REFLET_SOL = 0x9c7b55;

/** « #RRGGBB » d'une couleur 0xRRGGBB, pour ce qui se donne en CSS ou à `new Color`. */
export function enTexte(n: number): string {
  return `#${n.toString(16).padStart(6, '0').toUpperCase()}`;
}

const lineaire = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const canal = (n: number): [number, number, number] => [lineaire((n >> 16) & 255), lineaire((n >> 8) & 255), lineaire(n & 255)];

/**
 * La couleur linéaire (0 à 1) qu'on voit d'une surface horizontale d'albédo `albedo` sous cette lumière : albédo × (ambiante +
 * directe · sin(hauteur)) / π, par canal, bornée à 1, comme la rend three en Lambert sans correction de ton.
 */
export function couleurVue(albedo: number, l: Lumiere): [number, number, number] {
  const a = canal(albedo);
  const amb = canal(Number.parseInt(l.ambiante.couleur.slice(1), 16));
  const dir = canal(Number.parseInt(l.directionnelle.couleur.slice(1), 16));
  const cos = Math.max(0, l.directionnelle.position[1]);
  return [0, 1, 2].map((i) => Math.min(1, ((a[i] ?? 0) * ((amb[i] ?? 0) * l.ambiante.intensite + (dir[i] ?? 0) * l.directionnelle.intensite * cos)) / Math.PI)) as [number, number, number];
}

const luminance = (c: readonly [number, number, number]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Rapport de contraste WCAG entre deux couleurs linéaires. */
export function contrasteVue(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
}

/** Murs d'un volume simple (hangar, local, magasin…), par type de bâtiment : des tons chauds, jamais le gris des maquettes. */
const MURS: Readonly<Record<string, number>> = {
  hangar: 0xd9c9a3,
  local: 0xd2bfa0,
  chambre_froide: 0xc3d9df,
  magasin: 0xeaa95f,
};
const MURS_AUTRE = 0xd6cdb8;
export const teinteMurs = (type: string): number => MURS[type] ?? MURS_AUTRE;
/** Toit d'un volume simple : de la terre cuite, plus profonde sur le magasin. */
export const teinteToit = (type: string): number => (type === 'magasin' ? 0x9c3f2e : 0xb85c3f);
