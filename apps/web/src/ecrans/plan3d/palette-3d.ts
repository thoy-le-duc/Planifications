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
export const HERBE = 0x8ba367;
export const HERBE_LOIN = 0x859d6d;
/** Les trois verts de la prairie : herbe au soleil, herbe moyenne (HERBE), herbe d'ombre profonde. */
export const HERBE_CLAIRE = 0xa6b577;
export const HERBE_PROFONDE = 0x6f8a50;
/**
 * T130 : la prairie selon la saison (printemps : les constantes ci-dessus) : ombre, moyen, soleil, et les places sèches. Le vert reste au
 * moins égal au rouge : c'est à cela que le nuanceur du sol reconnaît l'herbe (./matieres-3d.ts).
 */
export const HERBES_SAISON = {
  printemps: { profonde: HERBE_PROFONDE, moyenne: HERBE, claire: HERBE_CLAIRE, seche: 0xaeac7a },
  ete: { profonde: 0x7f8f50, moyenne: 0x9aa462, claire: 0xb0b474, seche: 0xb6b07c },
  automne: { profonde: 0x70824a, moyenne: 0x8f9a5e, claire: 0xa6aa70, seche: 0xaca470 },
  hiver: { profonde: 0x687a56, moyenne: 0x7f8e68, claire: 0x949f7a, seche: 0x9e9c78 },
} as const;
/** T130 : bords de chemin, terre et herbe rase. */
export const BORD_CHEMIN = 0xaaa076;
/** Sol des zones et allées : sable chaud ; gravier clair des chemins et des limites de bandes. */
export const SABLE = 0xe8d9ae;
export const GRAVIER = 0xf1e7cc;
/** T133 : la route en enrobé gris et ses traits d'axe blancs, l'herbe rase de ses bas-côtés, les traces de roues d'un passage. */
export const ASPHALTE = 0x5c5f64;
export const MARQUAGE_ROUTE = 0xf7f4e6;
export const BAS_COTE = 0x929f68;
export const TRACE_ROUES = 0xa08a5c;
/** Terre travaillée : claire sous une planche vide, sombre sous une planche occupée ; flancs des zones. */
export const TERRE_VIDE = 0x8a6544;
export const TERRE_OCCUPEE = 0x4a3424;
export const TERRE_FLANC = 0x5e432e;
/** Bord terreux, doux, des zones qui affleurent à l'herbe. */
export const BORD_TERRE = 0x8e6b43;
/** T111 : les couronnes par sorte (claires au soleil), le bois des troncs, l'eau d'un bassin et sa berge, le sol d'une cour. */
export const COURONNES: Readonly<Record<string, number>> = { feuillu: 0x5d8c40, conifere: 0x39684a, fruitier: 0x7c9c46, noyer: 0x55793a, arbuste: 0x698c48 };
export const TRONC = 0x8a5f3c;
export const FRUIT = 0xf2603c;
export const EAU = 0x3fb4dc;
export const EAU_CLAIRE = 0xa5e6f2;
export const BERGE = 0xcdb98a;
export const COUR = 0xdcd0b4;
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
/** T128 : les toits choisis ; `solaire` : le bleu nuit des panneaux. */
const TOITS: Readonly<Record<string, number>> = { tuile: 0xc06a4a, tole_rouge: 0xa83a40, tole_grise: 0x98a0a8, solaire: 0x474b60 };
/** Toit d'un volume simple : de la terre cuite, plus profonde sur le magasin. */
export const teinteToit = (type: string, couverture?: string): number => TOITS[couverture ?? ''] ?? (type === 'magasin' ? 0x9c3f2e : 0xb85c3f);

/** La bâche des serres : un blanc légèrement bleuté, laiteux ; les arceaux, un métal clair ; le soleil, un or léger. */
export const BACHE = 0xe9f3ff;
export const METAL_CLAIR = 0xe9eef2;
export const SOLEIL_DORE = 0xffe0a0;
/** Opacité de la bâche à l'écran : laiteuse, les cultures restent reconnaissables dessous. */
export const OPACITE_BACHE_RENDUE = 0.3;

const canaux = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const hexDe = (h: string): number => Number.parseInt(h.slice(1), 16);
const melange = (a: number, b: number, t: number): number => {
  const [ar, ag, ab] = canaux(a);
  const [br, bg, bb] = canaux(b);
  const m = (x: number, y: number): number => Math.round(x + (y - x) * t);
  return (m(ar, br) << 16) | (m(ag, bg) << 8) | m(ab, bb);
};

/**
 * Le ciel en CSS : du zénith profond à l'horizon clair (une lueur chaude de jour, rien de nuit). `brume` est la couleur de l'horizon,
 * celle de la brume qui y fond la prairie. T122b : la vue fait glisser ce dégradé pour que son bas tombe sur l'horizon de la scène
 * (./soleil-3d.ts, `horizonEcran`) ; sous l'horizon, la brume seule. Aucun appel de dessin.
 */
export function cielDe(l: Lumiere): { readonly css: string; readonly brume: string } {
  const haut = hexDe(l.ciel.haut);
  const bas = hexDe(l.ciel.bas);
  const horizon = l.nuit ? bas : melange(bas, 0xffe4bd, 0.35);
  const t = (n: number): string => enTexte(n);
  return { css: `linear-gradient(to bottom, ${t(haut)} 20%, ${t(melange(haut, bas, 0.55))} 70%, ${t(horizon)} 100%)`, brume: t(horizon) };
}
