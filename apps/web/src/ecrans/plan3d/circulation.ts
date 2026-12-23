/**
 * T118 — le moteur de trajets des véhicules décoratifs de la ferme : tracteurs et voitures sur les chemins (T61) ; sans chemin
 * utilisable, une simple route droite le long du côté sud ; une voiture qui fait l'aller-retour jusqu'au bâtiment « magasin ».
 * Du décor, pas de la donnée : rien n'est lu des travaux ni du chiffre d'affaires, le hasard est celui d'une graine fixe par ferme
 * (mêmes trajets à chaque ouverture). Pur : ni React, ni three, ni Date, ni Math.random. Contrat : ./circulation.test.ts.
 *
 * Repère de la scène : x vers l'est, z vers le sud ; un cap `c` regarde dans la direction (sin c, cos c) (rotation y de three) ;
 * la droite du sens de marche est (−cos c, sin c).
 *
 * Marges : un chemin est rogné à la demi-largeur du plus large des véhicules (plus sa voie) des bâtiments et des planches ; un
 * chemin qui finit contre une façade est raccourci, jamais jeté en entier. Les virages sont arrondis. Un chemin assez large pour deux
 * véhicules a deux voies (chacun roule à droite) ; un chemin étroit n'en a qu'une, au milieu.
 */
import { coinsRectScene, type BatimentScene, type CheminScene, type PointScene, type SocleScene, type VolumeScene } from './scene.ts';
import { partiesDe } from './structure-serre.ts';

/** L'élément d'un tableau dont l'indice est connu valide (une exception sinon : un défaut du moteur, jamais une donnée). */
export function el<T>(tableau: readonly T[], i: number): T {
  const v = tableau[i];
  if (v === undefined) throw new Error(`indice ${String(i)} hors du tableau`);
  return v;
}

export interface EntreeCirculation {
  readonly socles: readonly (Pick<SocleScene, 'x' | 'z' | 'largeur' | 'profondeur' | 'angle'> & { readonly contour?: SocleScene['contour'] })[];
  readonly volumes: readonly Pick<VolumeScene, 'x' | 'z' | 'longueur' | 'largeur' | 'angle' | 'placee'>[];
  readonly batiments: readonly Pick<BatimentScene, 'id' | 'nom' | 'type' | 'x' | 'z' | 'largeur' | 'profondeur' | 'angle' | 'parties'>[];
  readonly chemins?: readonly CheminScene[] | undefined;
}

export type SorteVehicule = 'tracteur' | 'voiture';

export interface Trajet {
  readonly id: string;
  readonly sorte: 'chemin' | 'route' | 'magasin';
  /** Vrai : un circuit fermé (le dernier point rejoint le premier) ; faux : un aller-retour entre les deux bouts. */
  readonly boucle: boolean;
  readonly points: readonly PointScene[];
  /** Longueur (m) du tracé ; d'une boucle, du tour complet. */
  readonly longueur: number;
  /** Abscisse (m) de chaque point le long du tracé (le dernier point d'une boucle revient au départ). */
  readonly cumul: readonly number[];
  /** Pause (s) à chaque bout d'un aller-retour : le véhicule s'y retourne. */
  readonly pauses: readonly [number, number];
  /** Décalage latéral (m) à droite du sens de marche : deux voies sur un chemin large, 0 sur un chemin étroit. */
  readonly voie: number;
}

export interface Vehicule {
  readonly id: string;
  readonly sorte: SorteVehicule;
  readonly trajet: string;
  /** Vitesse (m/s) : environ 3 pour un tracteur, 8 pour une voiture. */
  readonly vitesse: number;
  /** Avance (s) du véhicule sur l'horloge : les véhicules d'un même tracé ne partent pas ensemble. */
  readonly decalage: number;
  readonly versMagasin: boolean;
  /** Numéro de teinte dans la palette du modèle. */
  readonly teinte: number;
}

export interface Circulation {
  readonly trajets: readonly Trajet[];
  readonly vehicules: readonly Vehicule[];
  /** La route droite (deux points, `boucle` faux) quand la ferme n'a aucun chemin utilisable ; sinon, et si la ferme est vide, nulle. */
  readonly route: Trajet | null;
}

export interface EtatVehicule {
  x: number;
  z: number;
  cap: number;
}

/** Agrandissement des modèles par rapport à leur taille réelle : lisibles de loin. */
export const ECHELLE_VEHICULES = 1.4;
const DEMI_LARGEUR_MAX_M = (1.9 * ECHELLE_VEHICULES) / 2;

/** Dimensions (m) des modèles : longueur, largeur, hauteur du toit. Partagées avec les formes et les feux. */
export const DIMENSIONS_VEHICULES: Readonly<Record<SorteVehicule, { readonly longueur: number; readonly largeur: number; readonly hauteur: number }>> = {
  tracteur: { longueur: 3.4 * ECHELLE_VEHICULES, largeur: 1.9 * ECHELLE_VEHICULES, hauteur: 2.5 * ECHELLE_VEHICULES },
  voiture: { longueur: 4.2 * ECHELLE_VEHICULES, largeur: 1.8 * ECHELLE_VEHICULES, hauteur: 1.45 * ECHELLE_VEHICULES },
};

const VITESSE_TRACTEUR = 3;
const VITESSE_VOITURE = 8;
/** Marge (m) des véhicules contre une emprise : la demi-largeur du plus large, et un souffle. */
const MARGE_M = DEMI_LARGEUR_MAX_M + 0.1;
/** Largeur d'un chemin qui offre deux voies : deux véhicules côte à côte et un jeu de 40 cm. */
const LARGEUR_DEUX_VOIES_M = 4 * DEMI_LARGEUR_MAX_M + 0.4;
const VOIE_MAX_M = 3.2;
/** Route droite : distance (m) au sud de la ferme, débord aux deux bouts, demi-écart des voies des voitures et des tracteurs. */
const DISTANCE_ROUTE_M = 12;
const DEBORD_ROUTE_M = 25;
const VOIE_VOITURES_M = 1.6;
const VOIE_TRACTEURS_M = 4.2;
const RAYON_VIRAGE_M = 3.4;
const ARRET_MAGASIN_M = 2.4;
const TOLERANCE_NOEUD_M = 0.6;
const PAS_ECHANTILLON_M = 0.5;
const LONGUEUR_MIN_TRONCON_M = 3;
const ETAPES_VIRAGE = 8;

// ── Hasard déterministe ─────────────────────────────────────────────────────────────────────

function graineDe(texte: string): number {
  let h = 2166136261;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 : un tirage dans [0, 1[ à chaque appel. */
function tirage(graine: number): () => number {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Emprises ────────────────────────────────────────────────────────────────────────────────

/** Un rectangle tourné, avec son cosinus, son sinus et sa boîte englobante (pré-filtre des segments). */
interface Rect {
  readonly cx: number;
  readonly cz: number;
  readonly c: number;
  readonly s: number;
  readonly hx: number;
  readonly hz: number;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

function rect(cx: number, cz: number, ex: number, ez: number, angle: number, marge = 0): Rect {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const hx = ex / 2 + marge;
  const hz = ez / 2 + marge;
  const wx = Math.abs(hx * c) + Math.abs(hz * s);
  const wz = Math.abs(hx * s) + Math.abs(hz * c);
  return { cx, cz, c, s, hx, hz, x0: cx - wx, x1: cx + wx, z0: cz - wz, z1: cz + wz };
}

const dans = (x: number, z: number, r: Rect): boolean => {
  const dx = (x - r.cx) * r.c - (z - r.cz) * r.s;
  const dz = (x - r.cx) * r.s + (z - r.cz) * r.c;
  return Math.abs(dx) < r.hx - 1e-6 && Math.abs(dz) < r.hz - 1e-6;
};

const chevauche = (r: Rect, x0: number, x1: number, z0: number, z1: number): boolean => r.x1 > x0 && r.x0 < x1 && r.z1 > z0 && r.z0 < z1;

/** Les emprises du plan : bâtiments et planches placées, agrandies de `marge`. */
function emprises(e: EntreeCirculation, marge: number): Rect[] {
  return [
    ...e.batiments.flatMap((b) => partiesDe(b)).map((b) => rect(b.x, b.z, b.largeur, b.profondeur, b.angle, marge)),
    ...e.volumes.filter((v) => v.placee).map((v) => rect(v.x, v.z, v.longueur, v.largeur, v.angle, marge)),
  ];
}

interface Boite {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** Les extrémités d'un segment de chemin (cx, cz, longueur, angle) : la direction est (sin angle, cos angle). */
function extremites(g: CheminScene['segments'][number]): [PointScene, PointScene] {
  const dx = (Math.sin(g.angle) * g.longueur) / 2;
  const dz = (Math.cos(g.angle) * g.longueur) / 2;
  return [{ x: g.cx - dx, z: g.cz - dz }, { x: g.cx + dx, z: g.cz + dz }];
}

/** La boîte de toute la ferme : emprises, socles et chemins ; nulle si rien n'est placé ni tracé. */
function boiteDeFerme(e: EntreeCirculation): Boite | null {
  const pts: PointScene[] = [];
  for (const b of e.batiments) pts.push(...coinsRectScene(b.x, b.z, b.largeur, b.profondeur, b.angle));
  for (const v of e.volumes) if (v.placee) pts.push(...coinsRectScene(v.x, v.z, v.longueur, v.largeur, v.angle));
  for (const s of e.socles) pts.push(...(s.contour ?? coinsRectScene(s.x, s.z, s.largeur, s.profondeur, s.angle)));
  for (const c of e.chemins ?? []) {
    for (const g of c.segments) {
      const [a, b] = extremites(g);
      pts.push(a, b);
    }
  }
  if (pts.length === 0) return null;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  return { x0, x1, z0, z1 };
}

/** Le segment [a, b] ne touche aucune emprise (échantillonné tous les 50 cm, bouts compris). */
function segmentLibre(a: PointScene, b: PointScene, obstacles: readonly Rect[]): boolean {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const z0 = Math.min(a.z, b.z);
  const z1 = Math.max(a.z, b.z);
  const proches = obstacles.filter((r) => chevauche(r, x0, x1, z0, z1));
  if (proches.length === 0) return true;
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(l / PAS_ECHANTILLON_M));
  for (let i = 0; i <= n; i += 1) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const z = a.z + ((b.z - a.z) * i) / n;
    if (proches.some((r) => dans(x, z, r))) return false;
  }
  return true;
}

/** Les tronçons libres d'un segment (au moins 3 m) : ce que les emprises agrandies ne recouvrent pas. Un chemin qui finit contre une façade est rogné. */
function rogner(a: PointScene, b: PointScene, obstacles: readonly Rect[]): [PointScene, PointScene][] {
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  if (l < LONGUEUR_MIN_TRONCON_M) return [];
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const z0 = Math.min(a.z, b.z);
  const z1 = Math.max(a.z, b.z);
  const proches = obstacles.filter((r) => chevauche(r, x0, x1, z0, z1));
  if (proches.length === 0) return [[a, b]];
  const n = Math.max(1, Math.ceil(l / PAS_ECHANTILLON_M));
  const point = (i: number): PointScene => ({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n });
  const troncons: [PointScene, PointScene][] = [];
  let debut = -1;
  for (let i = 0; i <= n; i += 1) {
    const p = point(i);
    const libre = !proches.some((r) => dans(p.x, p.z, r));
    if (libre && debut < 0) debut = i;
    if (debut >= 0 && (!libre || i === n)) {
      const fin = libre ? i : i - 1;
      if (((fin - debut) * l) / n >= LONGUEUR_MIN_TRONCON_M) troncons.push([point(debut), point(fin)]);
      debut = -1;
    }
  }
  return troncons;
}

// ── Tracés ──────────────────────────────────────────────────────────────────────────────────

function cumulDe(points: readonly PointScene[], boucle: boolean): number[] {
  const cumul = [0];
  const n = boucle ? points.length : points.length - 1;
  for (let i = 0; i < n; i += 1) {
    const a = el(points, i);
    const b = el(points, (i + 1) % points.length);
    cumul.push(el(cumul, i) + Math.hypot(b.x - a.x, b.z - a.z));
  }
  return cumul;
}

function trajet(id: string, sorte: Trajet['sorte'], boucle: boolean, points: readonly PointScene[], pauses: readonly [number, number] = [0, 0], voie = 0): Trajet {
  const cumul = cumulDe(points, boucle);
  return { id, sorte, boucle, points, longueur: el(cumul, cumul.length - 1), cumul, pauses, voie };
}

/** Arrondit les virages d'une polyligne (courbe de Bézier quadratique à chaque sommet) ; un virage qui entrerait dans une emprise reste anguleux. */
function arrondir(points: readonly PointScene[], obstacles: readonly Rect[]): PointScene[] {
  if (points.length < 3) return [...points];
  const sortie: PointScene[] = [el(points, 0)];
  for (let i = 1; i < points.length - 1; i += 1) {
    const a = el(points, i - 1);
    const p = el(points, i);
    const b = el(points, i + 1);
    const la = Math.hypot(p.x - a.x, p.z - a.z);
    const lb = Math.hypot(b.x - p.x, b.z - p.z);
    const d = Math.min(RAYON_VIRAGE_M, la / 2, lb / 2);
    const ux = (p.x - a.x) / (la || 1);
    const uz = (p.z - a.z) / (la || 1);
    const vx = (b.x - p.x) / (lb || 1);
    const vz = (b.z - p.z) / (lb || 1);
    const droit = Math.abs(ux * vz - uz * vx) < 1e-3 && ux * vx + uz * vz > 0;
    if (droit || d < 0.3) {
      sortie.push(p);
      continue;
    }
    const debut = { x: p.x - ux * d, z: p.z - uz * d };
    const fin = { x: p.x + vx * d, z: p.z + vz * d };
    const courbe: PointScene[] = [];
    for (let k = 0; k <= ETAPES_VIRAGE; k += 1) {
      const t = k / ETAPES_VIRAGE;
      const m = 1 - t;
      courbe.push({ x: m * m * debut.x + 2 * m * t * p.x + t * t * fin.x, z: m * m * debut.z + 2 * m * t * p.z + t * t * fin.z });
    }
    sortie.push(...(courbe.every((q) => !obstacles.some((r) => dans(q.x, q.z, r))) ? courbe : [p]));
  }
  sortie.push(el(points, points.length - 1));
  return sortie;
}

// ── Chemins ─────────────────────────────────────────────────────────────────────────────────

interface Lien {
  readonly n: number;
  readonly voie: number;
  readonly l: number;
}

interface Graphe {
  readonly noeuds: PointScene[];
  readonly voisins: Lien[][];
}

/** Deux voies si le chemin est assez large pour deux véhicules (à droite chacun), une seule (au milieu) sinon. */
const voieDe = (largeur: number): number => (largeur >= LARGEUR_DEUX_VOIES_M ? Math.min(VOIE_MAX_M, largeur / 4) : 0);

interface Seg {
  readonly a: PointScene;
  readonly b: PointScene;
  readonly voie: number;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/**
 * Le graphe des chemins : segments rognés aux emprises (marge d'un véhicule et de sa voie), coupés aux croisements et aux jonctions
 * en T, nœuds fusionnés à 60 cm (grille de hachage : pas de balayage de tous les nœuds).
 */
function grapheDesChemins(chemins: readonly CheminScene[], e: EntreeCirculation): Graphe {
  const parMarge = new Map<number, Rect[]>();
  const obstacles = (voie: number): Rect[] => {
    const marge = MARGE_M + voie;
    let r = parMarge.get(marge);
    if (r === undefined) {
      r = emprises(e, marge);
      parMarge.set(marge, r);
    }
    return r;
  };
  const segments: Seg[] = [];
  for (const c of chemins) {
    const voie = voieDe(c.largeur);
    for (const g of c.segments) {
      const [a, b] = extremites(g);
      for (const [p, q] of rogner(a, b, obstacles(voie))) {
        segments.push({ a: p, b: q, voie, x0: Math.min(p.x, q.x) - TOLERANCE_NOEUD_M, x1: Math.max(p.x, q.x) + TOLERANCE_NOEUD_M, z0: Math.min(p.z, q.z) - TOLERANCE_NOEUD_M, z1: Math.max(p.z, q.z) + TOLERANCE_NOEUD_M });
      }
    }
  }
  const noeuds: PointScene[] = [];
  const voisins: Lien[][] = [];
  const grille = new Map<string, number[]>();
  const cellule = (x: number): number => Math.floor(x / TOLERANCE_NOEUD_M);
  const noeud = (p: PointScene): number => {
    const cx = cellule(p.x);
    const cz = cellule(p.z);
    for (let i = cx - 1; i <= cx + 1; i += 1) {
      for (let j = cz - 1; j <= cz + 1; j += 1) {
        for (const k of grille.get(`${String(i)},${String(j)}`) ?? []) {
          const q = el(noeuds, k);
          if (Math.hypot(q.x - p.x, q.z - p.z) <= TOLERANCE_NOEUD_M) return k;
        }
      }
    }
    noeuds.push(p);
    voisins.push([]);
    const cle = `${String(cx)},${String(cz)}`;
    grille.set(cle, [...(grille.get(cle) ?? []), noeuds.length - 1]);
    return noeuds.length - 1;
  };
  const relier = (a: number, b: number, voie: number): void => {
    if (a === b) return;
    const na = el(noeuds, a);
    const nb = el(noeuds, b);
    const l = Math.hypot(nb.x - na.x, nb.z - na.z);
    const la = el(voisins, a);
    const lb = el(voisins, b);
    if (!la.some((v) => v.n === b)) la.push({ n: b, voie, l });
    if (!lb.some((v) => v.n === a)) lb.push({ n: a, voie, l });
  };
  segments.forEach((sg, i) => {
    const { a, b } = sg;
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const coupes = new Set<number>([0, 1]);
    segments.forEach((autre, j) => {
      if (i === j || autre.x1 < sg.x0 || autre.x0 > sg.x1 || autre.z1 < sg.z0 || autre.z0 > sg.z1) return;
      const { a: c, b: d } = autre;
      // Une extrémité de l'autre segment posée sur celui-ci (jonction en T).
      for (const p of [c, d]) {
        const t = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (l * l);
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        if (t > 0 && t < 1 && Math.hypot(p.x - px, p.z - pz) <= TOLERANCE_NOEUD_M) coupes.add(t);
      }
      // Croisement franc.
      const rx = b.x - a.x;
      const rz = b.z - a.z;
      const sx = d.x - c.x;
      const sz = d.z - c.z;
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-9) return;
      const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
      const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
      if (t > 0 && t < 1 && u > 0 && u < 1) coupes.add(t);
    });
    const ts = [...coupes].sort((p, q) => p - q);
    for (let k = 1; k < ts.length; k += 1) {
      const t0 = el(ts, k - 1);
      const t1 = el(ts, k);
      relier(noeud({ x: a.x + (b.x - a.x) * t0, z: a.z + (b.z - a.z) * t0 }), noeud({ x: a.x + (b.x - a.x) * t1, z: a.z + (b.z - a.z) * t1 }), sg.voie);
    }
  });
  return { noeuds, voisins };
}

interface Marche {
  readonly points: PointScene[];
  readonly voie: number;
}

/** Une marche au hasard dans le graphe, sans demi-tour sauf en bout de chemin : le tracé d'un véhicule. */
function marche(g: Graphe, hasard: () => number, longueurVisee: number): Marche | null {
  const actifs = g.noeuds.map((_, i) => i).filter((i) => el(g.voisins, i).length > 0);
  if (actifs.length === 0) return null;
  let courant = el(actifs, Math.floor(hasard() * actifs.length));
  let precedent = -1;
  const points: PointScene[] = [el(g.noeuds, courant)];
  let longueur = 0;
  let voie = Infinity;
  for (let pas = 0; pas < 16 && longueur < longueurVisee; pas += 1) {
    const choix = el(g.voisins, courant).filter((v) => v.n !== precedent);
    if (choix.length === 0) break;
    const lien = el(choix, Math.floor(hasard() * choix.length));
    longueur += lien.l;
    voie = Math.min(voie, lien.voie);
    points.push(el(g.noeuds, lien.n));
    precedent = courant;
    courant = lien.n;
  }
  return points.length < 2 ? null : { points, voie: Number.isFinite(voie) ? voie : 0 };
}

/** Le plus court chemin (en mètres) d'un nœud à tous les autres : longueurs et parents (Dijkstra sur un petit graphe). */
function plusCourts(g: Graphe, depart: number): { readonly dist: number[]; readonly parent: number[] } {
  const dist = g.noeuds.map(() => Infinity);
  const parent = g.noeuds.map(() => -1);
  const fait = g.noeuds.map(() => false);
  dist[depart] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < dist.length; i += 1) if (!fait[i] && (u < 0 || el(dist, i) < el(dist, u))) u = i;
    if (u < 0 || !Number.isFinite(el(dist, u))) break;
    fait[u] = true;
    for (const v of el(g.voisins, u)) {
      const d = el(dist, u) + v.l;
      if (d < el(dist, v.n)) {
        dist[v.n] = d;
        parent[v.n] = u;
      }
    }
  }
  return { dist, parent };
}

// ── Route droite ────────────────────────────────────────────────────────────────────────────

/** Un circuit en stade autour d'un segment de route : l'aller à droite (côté sud, vers l'est), un demi-tour, le retour à droite. */
function stade(xa: number, xb: number, z0: number, o: number): PointScene[] {
  const pts: PointScene[] = [{ x: xa, z: z0 + o }, { x: xb, z: z0 + o }];
  const etapes = 8;
  for (let k = 1; k < etapes; k += 1) {
    const phi = (k / etapes) * Math.PI;
    pts.push({ x: xb + o * Math.sin(phi), z: z0 + o * Math.cos(phi) });
  }
  pts.push({ x: xb, z: z0 - o }, { x: xa, z: z0 - o });
  for (let k = 1; k < etapes; k += 1) {
    const phi = Math.PI + (k / etapes) * Math.PI;
    pts.push({ x: xa + o * Math.sin(phi), z: z0 + o * Math.cos(phi) });
  }
  return pts;
}

/** Le point de la polyligne ouverte le plus proche de `p`, et sa distance. */
function plusProcheDe(p: PointScene, ligne: readonly PointScene[]): { readonly d: number; readonly q: PointScene } {
  let meilleur = { d: Infinity, q: p };
  for (let i = 0; i + 1 < ligne.length; i += 1) {
    const a = el(ligne, i);
    const b = el(ligne, i + 1);
    const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2));
    const q = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d < meilleur.d) meilleur = { d, q };
  }
  return meilleur;
}

// ── Magasin ─────────────────────────────────────────────────────────────────────────────────

interface Arret {
  readonly arret: PointScene;
  readonly nx: number;
  readonly nz: number;
}

/** Les arrêts possibles devant le magasin : trois par façade, à 2,4 m d'elle, avec la normale sortante. */
function arretsDuMagasin(m: { readonly x: number; readonly z: number; readonly largeur: number; readonly profondeur: number; readonly angle: number }): Arret[] {
  const c = Math.cos(m.angle);
  const s = Math.sin(m.angle);
  const local = (dx: number, dz: number): PointScene => ({ x: m.x + dx * c + dz * s, z: m.z - dx * s + dz * c });
  const arrets: Arret[] = [];
  for (const f of [0, -1 / 3, 1 / 3]) {
    arrets.push(
      { arret: local(f * m.largeur, m.profondeur / 2 + ARRET_MAGASIN_M), nx: s, nz: c },
      { arret: local(f * m.largeur, -m.profondeur / 2 - ARRET_MAGASIN_M), nx: -s, nz: -c },
      { arret: local(m.largeur / 2 + ARRET_MAGASIN_M, f * m.profondeur), nx: c, nz: -s },
      { arret: local(-m.largeur / 2 - ARRET_MAGASIN_M, f * m.profondeur), nx: -c, nz: s },
    );
  }
  return arrets;
}

/** Le tracé route → devant le magasin : droit, devant une façade, sans rien traverser ; nul si aucune façade ne s'ouvre sur la route. */
function trajetMagasinRoute(arrets: readonly Arret[], route: readonly PointScene[], obstacles: readonly Rect[]): PointScene[] | null {
  const classes = arrets.map((k) => ({ k, d: plusProcheDe(k.arret, route).d })).sort((a, b) => a.d - b.d);
  for (const { k } of classes) {
    // Le rayon part de l'arrêt vers l'extérieur ; son point le plus proche de la route est le début du tracé.
    let meilleur: { d: number; p: PointScene } | null = null;
    for (let u = 0; u <= 260; u += PAS_ECHANTILLON_M) {
      const p = { x: k.arret.x + k.nx * u, z: k.arret.z + k.nz * u };
      const d = plusProcheDe(p, route).d;
      if (meilleur === null || d < meilleur.d) meilleur = { d, p };
    }
    if (meilleur === null || meilleur.d > 1.5) continue;
    if (segmentLibre(meilleur.p, k.arret, obstacles)) return [meilleur.p, k.arret];
  }
  return null;
}

/** Le tracé chemins → devant le magasin : le plus court chemin du graphe jusqu'au nœud le plus proche d'une façade, puis l'arrêt. */
function trajetMagasinChemins(arrets: readonly Arret[], g: Graphe, hasard: () => number, obstacles: readonly Rect[]): PointScene[] | null {
  let cible: { d: number; n: number; arret: PointScene } | null = null;
  for (const k of arrets) {
    for (let n = 0; n < g.noeuds.length; n += 1) {
      if (el(g.voisins, n).length === 0) continue;
      const q = el(g.noeuds, n);
      const d = Math.hypot(q.x - k.arret.x, q.z - k.arret.z);
      if (d <= 40 && (cible === null || d < cible.d) && segmentLibre(q, k.arret, obstacles)) cible = { d, n, arret: k.arret };
    }
  }
  if (cible === null) return null;
  const arrivee = cible;
  const { dist, parent } = plusCourts(g, arrivee.n);
  const loin = dist.map((d, i) => ({ d, i })).filter((x) => Number.isFinite(x.d) && x.d >= 80 && x.d <= 320);
  const autres = dist.map((d, i) => ({ d, i })).filter((x) => Number.isFinite(x.d) && x.i !== arrivee.n).sort((a, b) => b.d - a.d).slice(0, 1);
  const candidats = loin.length > 0 ? loin : autres;
  const depart = candidats.length === 0 ? arrivee.n : el(candidats, Math.floor(hasard() * candidats.length)).i;
  const pts: PointScene[] = [];
  for (let n = depart; n >= 0; n = el(parent, n)) {
    pts.push(el(g.noeuds, n));
    if (n === arrivee.n) break;
  }
  pts.push(arrivee.arret);
  return pts;
}

// ── Clé ─────────────────────────────────────────────────────────────────────────────────────

const r3 = (x: number): string => String(Math.round(x * 1000));

/**
 * Une clé de ce qui détermine la circulation : la graine, les emprises (bâtiments, planches placées, socles) et les chemins. Elle ne
 * change pas pour un nom, une couleur, une culture ou une semaine : le moteur n'est relancé que si elle change.
 */
export function cleCirculation(e: EntreeCirculation, graine: string): string {
  const morceaux: string[] = [graine];
  for (const b of e.batiments) morceaux.push(`b${b.type === 'magasin' ? 'm' : ''}${r3(b.x)},${r3(b.z)},${r3(b.largeur)},${r3(b.profondeur)},${r3(b.angle)}`);
  for (const v of e.volumes) if (v.placee) morceaux.push(`v${r3(v.x)},${r3(v.z)},${r3(v.longueur)},${r3(v.largeur)},${r3(v.angle)}`);
  for (const s of e.socles) morceaux.push(`s${r3(s.x)},${r3(s.z)},${r3(s.largeur)},${r3(s.profondeur)},${r3(s.angle)}${s.contour === null || s.contour === undefined ? '' : s.contour.map((p) => `${r3(p.x)}:${r3(p.z)}`).join(';')}`);
  for (const c of e.chemins ?? []) {
    morceaux.push(`c${r3(c.largeur)}`);
    for (const g of c.segments) morceaux.push(`${r3(g.cx)},${r3(g.cz)},${r3(g.longueur)},${r3(g.angle)}`);
  }
  return morceaux.join('|');
}

// ── Génération ──────────────────────────────────────────────────────────────────────────────

const borne = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/** Les véhicules et leurs trajets pour une ferme : pur, déterministe selon la graine. */
export function genererCirculation(entree: EntreeCirculation, graine: string): Circulation {
  const boite = boiteDeFerme(entree);
  if (boite === null) return { trajets: [], vehicules: [], route: null };
  const hasard = tirage(graineDe(graine));
  const surface = (boite.x1 - boite.x0) * (boite.z1 - boite.z0);
  const nTracteurs = borne(2 + Math.floor(surface / 15000), 2, 4);
  const nVoitures = borne(2 + Math.floor(surface / 10000), 2, 5);
  const trajets: Trajet[] = [];
  const vehicules: Vehicule[] = [];
  const teinte = (): number => Math.floor(hasard() * 6);
  const marges = emprises(entree, MARGE_M);
  const magasin = entree.batiments.find((b) => b.type === 'magasin');
  const arrets = magasin === undefined ? [] : arretsDuMagasin(magasin);

  const graphe = grapheDesChemins(entree.chemins ?? [], entree);
  const aChemins = graphe.noeuds.some((_, i) => el(graphe.voisins, i).length > 0);

  if (aChemins) {
    // Voitures et tracteurs roulent sur les chemins : aucune route du bord.
    const sortes: SorteVehicule[] = [...Array<SorteVehicule>(nTracteurs).fill('tracteur'), ...Array<SorteVehicule>(nVoitures).fill('voiture')];
    let magasinPris = magasin === undefined;
    for (let i = 0; i < sortes.length; i += 1) {
      const sorte = el(sortes, i);
      if (sorte === 'voiture' && !magasinPris) {
        magasinPris = true;
        const pts = trajetMagasinChemins(arrets, graphe, hasard, marges);
        if (pts !== null) {
          const t = trajet('magasin', 'magasin', false, arrondir(pts, marges), [3, 6]);
          trajets.push(t);
          vehicules.push({ id: 'voiture-magasin', sorte: 'voiture', trajet: t.id, vitesse: VITESSE_VOITURE - 0.5, decalage: hasard() * 60, versMagasin: true, teinte: teinte() });
          continue;
        }
      }
      const m = marche(graphe, hasard, sorte === 'tracteur' ? 250 + hasard() * 350 : 400 + hasard() * 500);
      if (m === null) continue;
      const t = trajet(`chemin-${String(i)}`, 'chemin', false, arrondir(m.points, marges), [1.6, 1.6], m.voie);
      trajets.push(t);
      vehicules.push({ id: `${sorte}-${String(i)}`, sorte, trajet: t.id, vitesse: sorte === 'tracteur' ? VITESSE_TRACTEUR : VITESSE_VOITURE, decalage: hasard() * 600, versMagasin: false, teinte: teinte() });
    }
    return { trajets, vehicules, route: null };
  }

  // Sans chemin utilisable : une route droite le long du côté sud ; les voitures roulent près de l'axe, les tracteurs plus au large.
  const z0 = boite.z1 + DISTANCE_ROUTE_M;
  const xa = boite.x0 - DEBORD_ROUTE_M;
  const xb = boite.x1 + DEBORD_ROUTE_M;
  const axe = [{ x: xa, z: z0 }, { x: xb, z: z0 }];
  const voies = [
    { sorte: 'tracteur' as const, t: trajet('route-tracteur', 'route', true, stade(xa, xb, z0, VOIE_TRACTEURS_M)) },
    { sorte: 'voiture' as const, t: trajet('route-voiture', 'route', true, stade(xa, xb, z0, VOIE_VOITURES_M)) },
  ];
  let nVoituresRoute = nVoitures;
  if (magasin !== undefined) {
    const pts = trajetMagasinRoute(arrets, axe, marges);
    if (pts !== null) {
      const t = trajet('magasin', 'magasin', false, pts, [3, 6]);
      trajets.push(t);
      vehicules.push({ id: 'voiture-magasin', sorte: 'voiture', trajet: t.id, vitesse: VITESSE_VOITURE - 0.5, decalage: hasard() * 60, versMagasin: true, teinte: teinte() });
      nVoituresRoute -= 1;
    }
  }
  for (const voie of voies) {
    const n = voie.sorte === 'tracteur' ? nTracteurs : nVoituresRoute;
    const vitesse = voie.sorte === 'tracteur' ? VITESSE_TRACTEUR : VITESSE_VOITURE;
    const tour = voie.t.longueur / vitesse;
    const depart = hasard() * tour;
    trajets.push(voie.t);
    // Même vitesse sur une voie : aucun véhicule ne rattrape l'autre.
    for (let k = 0; k < n; k += 1) {
      vehicules.push({ id: `${voie.sorte}-route-${String(k)}`, sorte: voie.sorte, trajet: voie.t.id, vitesse, decalage: depart + (k / n) * tour + hasard() * tour * 0.1, versMagasin: false, teinte: teinte() });
    }
  }
  return { trajets, vehicules, route: trajet('route', 'route', false, axe) };
}

// ── État d'un véhicule ──────────────────────────────────────────────────────────────────────

interface PointSurTrace {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** Le point à l'abscisse `s` du tracé (borné, ou enroulé pour une boucle), et la direction du tronçon qui le porte, écrits dans `sortie`. */
function pointA(t: Trajet, s: number, sortie: PointSurTrace): void {
  const n = t.cumul.length - 1;
  const abscisse = t.boucle ? ((s % t.longueur) + t.longueur) % t.longueur : Math.min(t.longueur, Math.max(0, s));
  let bas = 0;
  let haut = n - 1;
  while (bas < haut) {
    const milieu = (bas + haut + 1) >> 1;
    if (el(t.cumul, milieu) <= abscisse) bas = milieu;
    else haut = milieu - 1;
  }
  const a = el(t.points, bas);
  const b = el(t.points, (bas + 1) % t.points.length);
  const l = el(t.cumul, bas + 1) - el(t.cumul, bas);
  const u = l > 0 ? (abscisse - el(t.cumul, bas)) / l : 0;
  sortie.dx = l > 0 ? (b.x - a.x) / l : 0;
  sortie.dz = l > 0 ? (b.z - a.z) / l : 1;
  sortie.x = a.x + (b.x - a.x) * u;
  sortie.z = a.z + (b.z - a.z) * u;
}

/** Distance (m) de regard pour lisser le cap dans les virages. */
const VISEE_M = 1.4;
const tamponA: PointSurTrace = { x: 0, z: 0, dx: 0, dz: 0 };
const tamponB: PointSurTrace = { x: 0, z: 0, dx: 0, dz: 0 };

/** Le cap (radians) à l'abscisse `s`, lissé : la direction de la corde entre deux points proches, de part et d'autre. */
function capA(t: Trajet, s: number, sens: 1 | -1): number {
  pointA(t, s + VISEE_M * sens, tamponA);
  pointA(t, s - VISEE_M * sens, tamponB);
  const dx = tamponA.x - tamponB.x;
  const dz = tamponA.z - tamponB.z;
  if (Math.hypot(dx, dz) > 1e-6) return Math.atan2(dx, dz);
  pointA(t, s, tamponA);
  return Math.atan2(tamponA.dx * sens, tamponA.dz * sens);
}

const lisseTour = (u: number): number => u * u * (3 - 2 * u);

/** Les trajets d'une circulation par identifiant (calculé une fois par circulation). */
const indexTrajets = new WeakMap<Circulation, Map<string, Trajet>>();
function trajetDe(c: Circulation, id: string): Trajet | undefined {
  let index = indexTrajets.get(c);
  if (index === undefined) {
    index = new Map(c.trajets.map((t) => [t.id, t]));
    indexTrajets.set(c, index);
  }
  return index.get(id);
}

/** Où est le véhicule à l'instant `tempsS` (secondes depuis l'ouverture de l'animation), et vers où il regarde : écrit dans `sortie`, sans allocation. */
export function etatVehiculeDans(c: Circulation, v: Vehicule, tempsS: number, sortie: EtatVehicule): EtatVehicule {
  const t = trajetDe(c, v.trajet);
  if (t === undefined || t.longueur <= 0) {
    sortie.x = 0;
    sortie.z = 0;
    sortie.cap = 0;
    return sortie;
  }
  const u = Math.max(0, tempsS + v.decalage);
  let s: number;
  let sens: 1 | -1 = 1;
  let demiTour = 0;
  if (t.boucle) {
    s = u * v.vitesse;
  } else {
    const allerS = t.longueur / v.vitesse;
    const p0 = el(t.pauses, 0);
    const p1 = el(t.pauses, 1);
    const m = u % (2 * allerS + p0 + p1);
    // Phases : aller, pause au bout (demi-tour dans la seconde et demie qui précède le départ), retour, pause au départ.
    const tour = (pause: number, ecoule: number): number => Math.PI * lisseTour(borne((ecoule - Math.max(0, pause - 1.5)) / Math.min(1.5, Math.max(pause, 1e-6)), 0, 1));
    if (m < allerS) {
      s = m * v.vitesse;
    } else if (m < allerS + p1) {
      s = t.longueur;
      demiTour = tour(p1, m - allerS);
    } else if (m < 2 * allerS + p1) {
      s = t.longueur - (m - allerS - p1) * v.vitesse;
      sens = -1;
    } else {
      s = 0;
      sens = -1;
      demiTour = tour(p0, m - 2 * allerS - p1);
    }
  }
  const cap = capA(t, s, sens) + demiTour;
  pointA(t, s, tamponA);
  // Décalage à droite du sens de marche (la voie) : suit le cap, donc passe d'un côté à l'autre pendant un demi-tour.
  sortie.x = tamponA.x - Math.cos(cap) * t.voie;
  sortie.z = tamponA.z + Math.sin(cap) * t.voie;
  sortie.cap = cap;
  return sortie;
}

/** Comme `etatVehiculeDans`, dans un nouvel objet (tests, usages hors image). */
export function etatDuVehicule(c: Circulation, v: Vehicule, tempsS: number): EtatVehicule {
  return etatVehiculeDans(c, v, tempsS, { x: 0, z: 0, cap: 0 });
}

/** Appels de dessin des véhicules (règle 3) : un par modèle présent (tracteur, voiture), 0 si le calque est décoché ou sans véhicule. */
export function appelsCirculation(c: Circulation, actif: boolean): number {
  return actif ? new Set(c.vehicules.map((v) => v.sorte)).size : 0;
}
