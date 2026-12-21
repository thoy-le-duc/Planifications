/**
 * T118 — le moteur de trajets des véhicules décoratifs de la ferme : tracteurs sur les chemins (T61), voitures sur la route du bord,
 * une voiture qui fait l'aller-retour jusqu'au bâtiment « magasin ». Du décor, pas de la donnée : rien n'est lu des travaux ni du
 * chiffre d'affaires, le hasard est celui d'une graine fixe par ferme (mêmes trajets à chaque ouverture). Pur : ni React, ni three,
 * ni Date, ni Math.random. Contrat : ./circulation.test.ts.
 *
 * Repère de la scène : x vers l'est, z vers le sud ; un cap `c` regarde dans la direction (sin c, cos c) (rotation y de three).
 */
import { coinsRectScene, type BatimentScene, type CheminScene, type PointScene, type SocleScene, type VolumeScene } from './scene.ts';

/** L'élément d'un tableau dont l'indice est connu valide (une exception sinon : un défaut du moteur, jamais une donnée). */
export function el<T>(tableau: readonly T[], i: number): T {
  const v = tableau[i];
  if (v === undefined) throw new Error(`indice ${String(i)} hors du tableau`);
  return v;
}

export interface EntreeCirculation {
  readonly socles: readonly (Pick<SocleScene, 'x' | 'z' | 'largeur' | 'profondeur' | 'angle'> & { readonly contour?: SocleScene['contour'] })[];
  readonly volumes: readonly Pick<VolumeScene, 'x' | 'z' | 'longueur' | 'largeur' | 'angle' | 'placee'>[];
  readonly batiments: readonly Pick<BatimentScene, 'id' | 'nom' | 'type' | 'x' | 'z' | 'largeur' | 'profondeur' | 'angle'>[];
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
  /** L'axe de la route du bord (anneau fermé autour de la ferme, `boucle`) ; nul si la ferme est vide. */
  readonly route: Trajet | null;
}

export interface EtatVehicule {
  readonly x: number;
  readonly z: number;
  readonly cap: number;
}

/** Dimensions (m) des modèles : longueur, largeur, hauteur du toit. Partagées avec les formes et les feux. */
export const DIMENSIONS_VEHICULES: Readonly<Record<SorteVehicule, { readonly longueur: number; readonly largeur: number; readonly hauteur: number }>> = {
  tracteur: { longueur: 3.4, largeur: 1.9, hauteur: 2.5 },
  voiture: { longueur: 4.2, largeur: 1.8, hauteur: 1.45 },
};

const VITESSE_TRACTEUR = 3;
const VITESSE_VOITURE = 8;
/** Marge (m) entre l'ensemble de la ferme et l'axe de la route, et largeur des voies. */
const MARGE_ROUTE_M = 9;
const VOIES_M = { tracteurHoraire: -2.4, voitureHoraire: -0.8, voitureAntiHoraire: 0.8, tracteurAntiHoraire: 2.4 } as const;
const RAYON_COIN_M = 9;
const ARRET_MAGASIN_M = 2.4;
const TOLERANCE_NOEUD_M = 0.6;
const PAS_ECHANTILLON_M = 0.5;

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

// ── Géométrie ───────────────────────────────────────────────────────────────────────────────

interface Rect {
  readonly cx: number;
  readonly cz: number;
  readonly ex: number;
  readonly ez: number;
  readonly angle: number;
}

const dansRect = (p: PointScene, r: Rect): boolean => {
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const dx = (p.x - r.cx) * c - (p.z - r.cz) * s;
  const dz = (p.x - r.cx) * s + (p.z - r.cz) * c;
  return Math.abs(dx) < r.ex / 2 - 1e-6 && Math.abs(dz) < r.ez / 2 - 1e-6;
};

const emprises = (e: EntreeCirculation): Rect[] => [
  ...e.batiments.map((b) => ({ cx: b.x, cz: b.z, ex: b.largeur, ez: b.profondeur, angle: b.angle })),
  ...e.volumes.filter((v) => v.placee).map((v) => ({ cx: v.x, cz: v.z, ex: v.longueur, ez: v.largeur, angle: v.angle })),
];

const libre = (p: PointScene, obstacles: readonly Rect[]): boolean => !obstacles.some((r) => dansRect(p, r));

/** Le segment [a, b] ne touche aucune emprise (échantillonné tous les 50 cm, bouts compris). */
function segmentLibre(a: PointScene, b: PointScene, obstacles: readonly Rect[]): boolean {
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(l / PAS_ECHANTILLON_M));
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    if (!libre({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, obstacles)) return false;
  }
  return true;
}

function cumulDe(points: readonly PointScene[], boucle: boolean): number[] {
  const cumul = [0];
  const n = boucle ? points.length : points.length - 1;
  for (let i = 0; i < n; i += 1) {
    const a = el(points, i);
    const b = el(points, (i + 1) % points.length);
    cumul.push((el(cumul, i)) + Math.hypot(b.x - a.x, b.z - a.z));
  }
  return cumul;
}

function trajet(id: string, sorte: Trajet['sorte'], boucle: boolean, points: readonly PointScene[], pauses: readonly [number, number] = [0, 0]): Trajet {
  const cumul = cumulDe(points, boucle);
  return { id, sorte, boucle, points, longueur: el(cumul, cumul.length - 1), cumul, pauses };
}

/** Le point à l'abscisse `s` du tracé (borné, ou enroulé pour une boucle), et la direction du tronçon qui le porte. */
function pointA(t: Trajet, s: number): { readonly x: number; readonly z: number; readonly dx: number; readonly dz: number } {
  const n = t.cumul.length - 1;
  const abscisse = t.boucle ? ((s % t.longueur) + t.longueur) % t.longueur : Math.min(t.longueur, Math.max(0, s));
  let i = 0;
  while (i < n - 1 && (el(t.cumul, i + 1)) <= abscisse) i += 1;
  const a = el(t.points, i);
  const b = el(t.points, (i + 1) % t.points.length);
  const l = (el(t.cumul, i + 1)) - (el(t.cumul, i));
  const u = l > 0 ? (abscisse - (el(t.cumul, i))) / l : 0;
  const dx = l > 0 ? (b.x - a.x) / l : 0;
  const dz = l > 0 ? (b.z - a.z) / l : 1;
  return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, dx, dz };
}

/** Distance (m) de regard pour lisser le cap dans les virages. */
const VISEE_M = 1.4;

/** Le cap (radians) à l'abscisse `s`, lissé : la direction de la corde entre deux points proches, de part et d'autre. */
function capA(t: Trajet, s: number, sens: 1 | -1): number {
  const av = pointA(t, s + VISEE_M * sens);
  const ar = pointA(t, s - VISEE_M * sens);
  const dx = av.x - ar.x;
  const dz = av.z - ar.z;
  if (Math.hypot(dx, dz) > 1e-6) return Math.atan2(dx, dz);
  const p = pointA(t, s);
  return Math.atan2(p.dx * sens, p.dz * sens);
}

// ── Route du bord ───────────────────────────────────────────────────────────────────────────

interface Boite {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

function boiteDeFerme(e: EntreeCirculation, obstacles: readonly Rect[]): Boite | null {
  const pts: PointScene[] = [];
  for (const r of obstacles) pts.push(...coinsRectScene(r.cx, r.cz, r.ex, r.ez, r.angle));
  for (const s of e.socles) pts.push(...(s.contour ?? coinsRectScene(s.x, s.z, s.largeur, s.profondeur, s.angle)));
  if (pts.length === 0) return null;
  for (const c of e.chemins ?? []) {
    for (const g of c.segments) {
      const [a, b] = extremites(g);
      pts.push(a, b);
    }
  }
  const xs = pts.map((p) => p.x);
  const zs = pts.map((p) => p.z);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

/** Un anneau (sens horaire sur le plan x → z) autour de la boîte, agrandi de `marge`, aux coins arrondis. */
function anneau(b: Boite, marge: number): PointScene[] {
  const x0 = b.x0 - marge;
  const x1 = b.x1 + marge;
  const z0 = b.z0 - marge;
  const z1 = b.z1 + marge;
  const r = Math.max(1, Math.min(RAYON_COIN_M, (x1 - x0) / 2 - 0.5, (z1 - z0) / 2 - 0.5));
  // Sens horaire sur le plan (x vers la droite, z vers le bas) : haut-droite, bas-droite, bas-gauche, haut-gauche ; l'angle décroît.
  const coins: readonly { readonly cx: number; readonly cz: number; readonly depart: number }[] = [
    { cx: x1 - r, cz: z0 + r, depart: Math.PI },
    { cx: x1 - r, cz: z1 - r, depart: Math.PI / 2 },
    { cx: x0 + r, cz: z1 - r, depart: 0 },
    { cx: x0 + r, cz: z0 + r, depart: -Math.PI / 2 },
  ];
  const points: PointScene[] = [];
  for (const c of coins) {
    for (let k = 0; k <= 4; k += 1) {
      const a = c.depart - (k * Math.PI) / 8;
      points.push({ x: c.cx + r * Math.sin(a), z: c.cz + r * Math.cos(a) });
    }
  }
  return points;
}

/** Les extrémités d'un segment de chemin (cx, cz, longueur, angle) : la direction est (sin angle, cos angle). */
function extremites(g: CheminScene['segments'][number]): [PointScene, PointScene] {
  const dx = (Math.sin(g.angle) * g.longueur) / 2;
  const dz = (Math.cos(g.angle) * g.longueur) / 2;
  return [{ x: g.cx - dx, z: g.cz - dz }, { x: g.cx + dx, z: g.cz + dz }];
}

/** Décale d'une voie (m vers l'extérieur, négatif vers l'intérieur) un anneau de la route : les voies partagent le même tracé, élargi. */
function voie(axe: readonly PointScene[], decalage: number, sensHoraire: boolean): PointScene[] {
  const n = axe.length;
  const cx = axe.reduce((s, p) => s + p.x, 0) / n;
  const cz = axe.reduce((s, p) => s + p.z, 0) / n;
  const pts = axe.map((p, i) => {
    const a = el(axe, (i + n - 1) % n);
    const b = el(axe, (i + 1) % n);
    let nx = b.z - a.z;
    let nz = a.x - b.x;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    // La normale pointe vers l'extérieur de l'anneau.
    if (nx * (p.x - cx) + nz * (p.z - cz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    return { x: p.x + nx * decalage, z: p.z + nz * decalage };
  });
  return sensHoraire ? pts : pts.reverse();
}

// ── Chemins ─────────────────────────────────────────────────────────────────────────────────

interface Graphe {
  readonly noeuds: PointScene[];
  readonly voisins: number[][];
}

/** Le graphe des chemins : segments libres de toute emprise, coupés aux croisements et aux jonctions en T, nœuds fusionnés à 60 cm. */
function grapheDesChemins(chemins: readonly CheminScene[], obstacles: readonly Rect[]): Graphe {
  const segments: [PointScene, PointScene][] = [];
  for (const c of chemins) {
    for (const g of c.segments) {
      const [a, b] = extremites(g);
      if (g.longueur > 0.1 && segmentLibre(a, b, obstacles)) segments.push([a, b]);
    }
  }
  const noeuds: PointScene[] = [];
  const voisins: number[][] = [];
  const noeud = (p: PointScene): number => {
    const i = noeuds.findIndex((q) => Math.hypot(q.x - p.x, q.z - p.z) <= TOLERANCE_NOEUD_M);
    if (i >= 0) return i;
    noeuds.push(p);
    voisins.push([]);
    return noeuds.length - 1;
  };
  const relier = (a: number, b: number): void => {
    if (a === b) return;
    if (!(el(voisins, a)).includes(b)) (el(voisins, a)).push(b);
    if (!(el(voisins, b)).includes(a)) (el(voisins, b)).push(a);
  };
  segments.forEach(([a, b], i) => {
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const coupes = new Set<number>([0, 1]);
    segments.forEach(([c, d], j) => {
      if (i === j) return;
      // Une extrémité de l'autre segment posée sur celui-ci (jonction en T).
      for (const p of [c, d]) {
        const t = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (l * l);
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        if (t > 0 && t < 1 && Math.hypot(p.x - px, p.z - pz) <= TOLERANCE_NOEUD_M) coupes.add(t);
      }
      // Croisement franc.
      const r = { x: b.x - a.x, z: b.z - a.z };
      const s = { x: d.x - c.x, z: d.z - c.z };
      const den = r.x * s.z - r.z * s.x;
      if (Math.abs(den) < 1e-9) return;
      const t = ((c.x - a.x) * s.z - (c.z - a.z) * s.x) / den;
      const u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
      if (t > 0 && t < 1 && u > 0 && u < 1) coupes.add(t);
    });
    const ts = [...coupes].sort((p, q) => p - q);
    for (let k = 1; k < ts.length; k += 1) {
      const t0 = el(ts, k - 1);
      const t1 = el(ts, k);
      relier(noeud({ x: a.x + (b.x - a.x) * t0, z: a.z + (b.z - a.z) * t0 }), noeud({ x: a.x + (b.x - a.x) * t1, z: a.z + (b.z - a.z) * t1 }));
    }
  });
  return { noeuds, voisins };
}

/** Une marche au hasard dans le graphe, sans demi-tour sauf en bout de chemin : le tracé d'un tracteur. */
function marche(g: Graphe, hasard: () => number, longueurVisee: number): PointScene[] {
  const actifs = g.noeuds.map((_, i) => i).filter((i) => (el(g.voisins, i)).length > 0);
  if (actifs.length === 0) return [];
  let courant = el(actifs, Math.floor(hasard() * actifs.length));
  let precedent = -1;
  const pts: PointScene[] = [el(g.noeuds, courant)];
  let longueur = 0;
  for (let pas = 0; pas < 14 && longueur < longueurVisee; pas += 1) {
    const choix = (el(g.voisins, courant)).filter((v) => v !== precedent);
    if (choix.length === 0) break;
    const suivant = el(choix, Math.floor(hasard() * choix.length));
    const a = el(g.noeuds, courant);
    const b = el(g.noeuds, suivant);
    longueur += Math.hypot(b.x - a.x, b.z - a.z);
    pts.push(b);
    precedent = courant;
    courant = suivant;
  }
  return pts;
}

// ── Magasin ─────────────────────────────────────────────────────────────────────────────────

/** Distance d'un point à un anneau (polyligne fermée) et le point le plus proche. */
function plusProcheDe(p: PointScene, anneauPts: readonly PointScene[]): { readonly d: number; readonly q: PointScene } {
  let meilleur = { d: Infinity, q: p };
  anneauPts.forEach((a, i) => {
    const b = el(anneauPts, (i + 1) % anneauPts.length);
    const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2));
    const q = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d < meilleur.d) meilleur = { d, q };
  });
  return meilleur;
}

/** Le tracé route → devant le magasin : droit, devant une façade, sans rien traverser ; nul si aucune façade ne s'ouvre sur la route. */
function trajetMagasin(m: Rect, axe: readonly PointScene[], obstacles: readonly Rect[]): PointScene[] | null {
  const c = Math.cos(m.angle);
  const s = Math.sin(m.angle);
  const local = (dx: number, dz: number): PointScene => ({ x: m.cx + dx * c + dz * s, z: m.cz - dx * s + dz * c });
  const candidats: { readonly arret: PointScene; readonly nx: number; readonly nz: number }[] = [];
  for (const fraction of [0, -1 / 3, 1 / 3]) {
    candidats.push(
      { arret: local(fraction * m.ex, m.ez / 2 + ARRET_MAGASIN_M), nx: s * 0 + s, nz: c },
      { arret: local(fraction * m.ex, -m.ez / 2 - ARRET_MAGASIN_M), nx: -s, nz: -c },
      { arret: local(m.ex / 2 + ARRET_MAGASIN_M, fraction * m.ez), nx: c, nz: -s },
      { arret: local(-m.ex / 2 - ARRET_MAGASIN_M, fraction * m.ez), nx: -c, nz: s },
    );
  }
  const classes = candidats
    .map((k) => ({ k, d: plusProcheDe(k.arret, axe).d }))
    .sort((a, b) => a.d - b.d);
  const autres = obstacles.filter((r) => r !== m);
  for (const { k } of classes) {
    // Le rayon part de l'arrêt vers l'extérieur ; son point le plus proche de la route est le début du tracé.
    let meilleur: { d: number; p: PointScene } | null = null;
    for (let u = 0; u <= 260; u += PAS_ECHANTILLON_M) {
      const p = { x: k.arret.x + k.nx * u, z: k.arret.z + k.nz * u };
      const d = plusProcheDe(p, axe).d;
      if (meilleur === null || d < meilleur.d) meilleur = { d, p };
    }
    if (meilleur === null || meilleur.d > 1.5) continue;
    if (segmentLibre(meilleur.p, k.arret, [...autres, m])) return [meilleur.p, k.arret];
  }
  return null;
}

// ── Génération ──────────────────────────────────────────────────────────────────────────────

const borne = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/** Les véhicules et leurs trajets pour une ferme : pur, déterministe selon la graine. */
export function genererCirculation(entree: EntreeCirculation, graine: string): Circulation {
  const obstacles = emprises(entree);
  const boite = boiteDeFerme(entree, obstacles);
  if (boite === null) return { trajets: [], vehicules: [], route: null };
  const hasard = tirage(graineDe(graine));
  const surface = (boite.x1 - boite.x0) * (boite.z1 - boite.z0);
  const nTracteurs = borne(2 + Math.floor(surface / 15000), 2, 4);
  const nVoitures = borne(2 + Math.floor(surface / 10000), 2, 5);
  const axe = anneau(boite, MARGE_ROUTE_M);
  const trajets: Trajet[] = [];
  const vehicules: Vehicule[] = [];

  const voies = {
    tracteurHoraire: trajet('route-tracteur-h', 'route', true, voie(axe, VOIES_M.tracteurHoraire, true)),
    voitureHoraire: trajet('route-voiture-h', 'route', true, voie(axe, VOIES_M.voitureHoraire, true)),
    voitureAntiHoraire: trajet('route-voiture-a', 'route', true, voie(axe, VOIES_M.voitureAntiHoraire, false)),
    tracteurAntiHoraire: trajet('route-tracteur-a', 'route', true, voie(axe, VOIES_M.tracteurAntiHoraire, false)),
  };
  const utilisees = new Set<Trajet>();
  const teinte = (): number => Math.floor(hasard() * 6);

  // Les tracteurs : sur les chemins s'il y en a, sinon sur la route.
  const graphe = grapheDesChemins(entree.chemins ?? [], obstacles);
  const aChemins = graphe.noeuds.some((_, i) => (el(graphe.voisins, i)).length > 0);
  const surRoute: { sorte: SorteVehicule; trajet: Trajet }[] = [];
  for (let i = 0; i < nTracteurs; i += 1) {
    const pts = aChemins ? marche(graphe, hasard, 120 + hasard() * 280) : [];
    if (pts.length >= 2) {
      const t = trajet(`chemin-${String(i)}`, 'chemin', false, pts, [1.6, 1.6]);
      trajets.push(t);
      vehicules.push({ id: `tracteur-${String(i)}`, sorte: 'tracteur', trajet: t.id, vitesse: VITESSE_TRACTEUR, decalage: hasard() * 600, versMagasin: false, teinte: teinte() });
    } else {
      surRoute.push({ sorte: 'tracteur', trajet: i % 2 === 0 ? voies.tracteurHoraire : voies.tracteurAntiHoraire });
    }
  }

  // Les voitures : sur la route, dont une qui va au magasin.
  const magasin = entree.batiments.find((b) => b.type === 'magasin');
  let nSurRoute = nVoitures;
  if (magasin !== undefined) {
    const rect: Rect = { cx: magasin.x, cz: magasin.z, ex: magasin.largeur, ez: magasin.profondeur, angle: magasin.angle };
    const pts = trajetMagasin(rect, axe, obstacles.map((r) => (r.cx === rect.cx && r.cz === rect.cz && r.ex === rect.ex && r.ez === rect.ez && r.angle === rect.angle ? rect : r)));
    if (pts !== null) {
      const t = trajet('magasin', 'magasin', false, pts, [3, 6]);
      trajets.push(t);
      vehicules.push({ id: 'voiture-magasin', sorte: 'voiture', trajet: t.id, vitesse: VITESSE_VOITURE - 0.5, decalage: hasard() * 60, versMagasin: true, teinte: teinte() });
      nSurRoute -= 1;
    }
  }
  for (let i = 0; i < nSurRoute; i += 1) surRoute.push({ sorte: 'voiture', trajet: i % 2 === 0 ? voies.voitureHoraire : voies.voitureAntiHoraire });

  // Sur la route, les véhicules d'une même voie se répartissent sur le tour (même vitesse : aucun ne rattrape l'autre).
  const parVoie = new Map<Trajet, { sorte: SorteVehicule }[]>();
  for (const r of surRoute) parVoie.set(r.trajet, [...(parVoie.get(r.trajet) ?? []), r]);
  for (const [t, liste] of parVoie) {
    utilisees.add(t);
    const sorte = (liste[0] as { sorte: SorteVehicule }).sorte;
    const vitesse = sorte === 'tracteur' ? VITESSE_TRACTEUR : VITESSE_VOITURE;
    const tour = t.longueur / vitesse;
    const depart = hasard() * tour;
    liste.forEach((_, k) => {
      vehicules.push({ id: `${sorte}-${t.id}-${String(k)}`, sorte, trajet: t.id, vitesse, decalage: depart + (k / liste.length) * tour + hasard() * tour * 0.1, versMagasin: false, teinte: teinte() });
    });
  }
  trajets.push(...utilisees);
  return { trajets, vehicules, route: trajet('route', 'route', true, axe) };
}

// ── État d'un véhicule ──────────────────────────────────────────────────────────────────────

const lisseTour = (u: number): number => u * u * (3 - 2 * u);

/** Où est le véhicule à l'instant `tempsS` (secondes depuis l'ouverture de l'animation), et vers où il regarde. */
export function etatDuVehicule(c: Circulation, v: Vehicule, tempsS: number): EtatVehicule {
  const t = c.trajets.find((x) => x.id === v.trajet);
  if (t === undefined || t.longueur <= 0) return { x: 0, z: 0, cap: 0 };
  const u = Math.max(0, tempsS + v.decalage);
  if (t.boucle) {
    const s = u * v.vitesse;
    const p = pointA(t, s);
    return { x: p.x, z: p.z, cap: capA(t, s, 1) };
  }
  const allerS = t.longueur / v.vitesse;
  const [p0, p1] = t.pauses;
  const periode = 2 * allerS + p0 + p1;
  const m = u % periode;
  // Phases : aller, pause au bout, retour, pause au départ ; le demi-tour se fait dans la seconde et demie qui précède le départ.
  const demiTour = (ancien: number, pause: number, ecoule: number): number => ancien + Math.PI * lisseTour(borne((ecoule - Math.max(0, pause - 1.5)) / Math.min(1.5, Math.max(pause, 1e-6)), 0, 1));
  if (m < allerS) {
    const s = m * v.vitesse;
    const p = pointA(t, s);
    return { x: p.x, z: p.z, cap: capA(t, s, 1) };
  }
  if (m < allerS + p1) {
    const p = pointA(t, t.longueur);
    return { x: p.x, z: p.z, cap: demiTour(capA(t, t.longueur, 1), p1, m - allerS) };
  }
  if (m < 2 * allerS + p1) {
    const s = t.longueur - (m - allerS - p1) * v.vitesse;
    const p = pointA(t, s);
    return { x: p.x, z: p.z, cap: capA(t, s, -1) };
  }
  const p = pointA(t, 0);
  return { x: p.x, z: p.z, cap: demiTour(capA(t, 0, -1), p0, m - 2 * allerS - p1) };
}

/** Appels de dessin des véhicules (règle 3) : un par modèle présent (tracteur, voiture), 0 si le calque est décoché ou sans véhicule. */
export function appelsCirculation(c: Circulation, actif: boolean): number {
  return actif ? new Set(c.vehicules.map((v) => v.sorte)).size : 0;
}
