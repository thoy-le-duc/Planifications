/**
 * T118, T133 — le moteur de trajets des véhicules décoratifs : ce qui roule va là où ça roule en vrai.
 *   - Voitures de passage : la route publique seulement, d'un bout à l'autre, à leur droite ; elles naissent et disparaissent à ses bouts.
 *   - Voitures du magasin : de la route (à défaut, du bout des chemins) jusqu'au bâtiment « magasin » par les chemins raccordés, et retour.
 *   - Tracteurs : par le plus court trajet, d'un bâtiment ou d'une serre à l'autre, sur les chemins (et la route pour passer de l'un à
 *     l'autre) ; un chemin qui suit l'allée d'une serre y entre.
 *   - Un passage (« piste »), un chemin raccordé à rien, une ferme sans route ni chemin : personne.
 * Du décor, pas de la donnée : rien n'est lu des travaux ni du chiffre d'affaires, le hasard est celui d'une graine fixe par ferme
 * (mêmes trajets à chaque ouverture). Pur : ni React, ni three, ni Date, ni Math.random. Contrats : ./circulation-routes.test.ts, puis
 * ./circulation.test.ts.
 *
 * Repère de la scène : x vers l'est, z vers le sud ; un cap `c` regarde dans la direction (sin c, cos c) (rotation y de three) ;
 * la droite du sens de marche est (−cos c, sin c).
 *
 * Marges : un chemin est rogné à la demi-largeur du plus large des véhicules (plus sa voie) des bâtiments et des planches ; un
 * chemin qui finit contre une façade est raccourci, jamais jeté en entier. Les virages sont arrondis. Une ligne assez large pour deux
 * véhicules a deux voies (chacun roule à droite) ; une ligne étroite n'en a qu'une, au milieu.
 */
import { ecart, el, lignesDe, plusProche, raccord, type LigneVoie } from './reseau-chemins.ts';
import type { BatimentScene, CheminScene, PointScene, SocleScene, VolumeScene } from './scene.ts';
import { partiesDe } from './parties-serre.ts';

export { el };

export interface EntreeCirculation {
  readonly socles: readonly (Pick<SocleScene, 'x' | 'z' | 'largeur' | 'profondeur' | 'angle'> & { readonly contour?: SocleScene['contour'] })[];
  readonly volumes: readonly Pick<VolumeScene, 'x' | 'z' | 'longueur' | 'largeur' | 'angle' | 'placee'>[];
  readonly batiments: readonly Pick<BatimentScene, 'id' | 'nom' | 'type' | 'x' | 'z' | 'largeur' | 'profondeur' | 'angle' | 'parties' | 'allees' | 'largeurAllee' | 'largeursAllees'>[];
  readonly chemins?: readonly CheminScene[];
}

export type SorteVehicule = 'tracteur' | 'voiture';

/** Ce que suit le milieu d'un véhicule : une ligne, et l'abscisse (m) de chacun de ses points. */
interface Trace {
  readonly points: readonly PointScene[];
  readonly cumul: readonly number[];
  readonly longueur: number;
}

export interface Trajet {
  readonly id: string;
  readonly sorte: 'chemin' | 'route' | 'magasin';
  /** L'axe suivi, virages arrondis. */
  readonly points: readonly PointScene[];
  /** Décalage latéral (m) le plus petit, à droite du sens de marche : 0 si le trajet passe par une ligne à une seule voie. */
  readonly voie: number;
  /** Chaque sens a sa trace, déjà décalée à sa droite ; `retour` nul : un passage, d'un bout à l'autre, puis de nouveau du premier. */
  readonly aller: Trace;
  readonly retour: Trace | null;
  /** Pause (s) au départ et à l'arrivée d'un aller-retour : le véhicule s'y retourne. */
  readonly pauses: readonly [number, number];
  /** Vrai : le départ est un bord de la ferme, où le véhicule naît et disparaît. */
  readonly depuisLeBord: boolean;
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
  /** T133 : toujours nulle. La route droite inventée au bord d'une ferme sans chemin (T118) n'existe plus. */
  readonly route: Trajet | null;
}

export interface EtatVehicule {
  x: number;
  z: number;
  cap: number;
  /** De 0 à 1 : le véhicule naît et disparaît en quelques mètres au bord de la ferme ; 1 partout ailleurs. */
  echelle?: number;
}

/** Dimensions réelles (m) des modèles : longueur, largeur (hors pneus), hauteur du toit. Partagées avec les formes et les feux. */
export const DIMENSIONS_VEHICULES: Readonly<Record<SorteVehicule, { readonly longueur: number; readonly largeur: number; readonly hauteur: number }>> = {
  tracteur: { longueur: 3.4, largeur: 1.9, hauteur: 2.5 },
  voiture: { longueur: 4.2, largeur: 1.8, hauteur: 1.45 },
};

const VITESSE_TRACTEUR = 3;
const VITESSE_VOITURE = 8;
/** Demi-largeur du plus large des véhicules : le tracteur, au bord de ses roues arrière. */
const DEMI_LARGEUR_M = 1.15;
/** Marge (m) des véhicules contre une emprise : la demi-largeur du plus large, et un souffle. */
const MARGE_M = DEMI_LARGEUR_M + 0.1;
/** Largeur d'un chemin qui offre deux voies : deux véhicules côte à côte et un jeu de 20 cm. */
const LARGEUR_DEUX_VOIES_M = 4 * DEMI_LARGEUR_M + 0.2;
const VOIE_MAX_M = 3.2;
/** Un virage s'arrondit d'autant plus large qu'il tourne peu ; la courbe passe à 1,20 m au plus du sommet. */
const COUPE_VIRAGE_M = 2.4;
const TANGENTE_MAX_M = 12;
const ETAPES_VIRAGE = 8;
/** Distance (m) sur laquelle un véhicule change de voie, ou se remet au milieu pour s'arrêter. */
const CHANGE_VOIE_M = 10;
const ARRET_MAGASIN_M = 2.9;
/** Le magasin est desservi s'il est à cette distance (m) d'un chemin, de sa façade ; un tracteur s'arrête sur le chemin, à 15 m au plus. */
const ACCES_MAGASIN_M = 25;
const DESSERTE_M = 15;
/** Deux arrêts plus proches que cela ne font pas un trajet. */
const TRAJET_MIN_M = 10;
const DESTINATIONS_MAX = 40;
const TOLERANCE_NOEUD_M = 0.6;
const PAS_ECHANTILLON_M = 0.5;
/** Longueur (m) sur laquelle un véhicule naît ou disparaît au bord de la ferme. */
const NAISSANCE_M = 5;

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
  /** T133 : les allées d'une serre, où l'on passe d'un bord à l'autre. */
  readonly allees?: readonly Rect[];
}

function rect(cx: number, cz: number, ex: number, ez: number, angle: number, marge = 0, allees: readonly Rect[] = []): Rect {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const hx = ex / 2 + marge;
  const hz = ez / 2 + marge;
  const wx = Math.abs(hx * c) + Math.abs(hz * s);
  const wz = Math.abs(hx * s) + Math.abs(hz * c);
  return { cx, cz, c, s, hx, hz, x0: cx - wx, x1: cx + wx, z0: cz - wz, z1: cz + wz, ...(allees.length === 0 ? {} : { allees }) };
}

const dans = (x: number, z: number, r: Rect): boolean => {
  const dx = (x - r.cx) * r.c - (z - r.cz) * r.s;
  const dz = (x - r.cx) * r.s + (z - r.cz) * r.c;
  return Math.abs(dx) < r.hx - 1e-6 && Math.abs(dz) < r.hz - 1e-6 && r.allees?.some((a) => dans(x, z, a)) !== true;
};

/** Ce qui reste praticable (l'axe d'un véhicule) des allées d'une serre, d'un bord à l'autre. */
function alleesDe(b: EntreeCirculation['batiments'][number], marge: number): Rect[] {
  return (b.allees ?? []).flatMap((z, i) => {
    const large = (b.largeursAllees?.[i] ?? b.largeurAllee ?? 0) - 2 * marge;
    return large <= 0 ? [] : [rect(b.x + z * Math.sin(b.angle), b.z + z * Math.cos(b.angle), b.largeur + 4 * marge, large, b.angle)];
  });
}

/** Les emprises du plan : bâtiments (sans les allées des serres) et planches placées, agrandies de `marge`. */
function emprises(e: EntreeCirculation, marge: number): Rect[] {
  return [
    ...e.batiments.flatMap((b) => {
      const allees = alleesDe(b, marge);
      return partiesDe(b).map((p) => rect(p.x, p.z, p.largeur, p.profondeur, p.angle, marge, allees));
    }),
    ...e.volumes.filter((v) => v.placee).map((v) => rect(v.x, v.z, v.longueur, v.largeur, v.angle, marge)),
  ];
}

/** Surface (m²) de la boîte de toute la ferme : emprises, socles et chemins. */
function surfaceDeFerme(e: EntreeCirculation, lignes: readonly LigneVoie[]): number {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  const etendre = (b: Pick<Rect, 'x0' | 'x1' | 'z0' | 'z1'>): void => {
    [x0, x1, z0, z1] = [Math.min(x0, b.x0), Math.max(x1, b.x1), Math.min(z0, b.z0), Math.max(z1, b.z1)];
  };
  emprises(e, 0).forEach(etendre);
  for (const s of e.socles) etendre(rect(s.x, s.z, s.largeur, s.profondeur, s.angle));
  for (const l of lignes) for (const p of l.points) etendre({ x0: p.x, x1: p.x, z0: p.z, z1: p.z });
  return x0 > x1 ? 0 : (x1 - x0) * (z1 - z0);
}

/** Les emprises que touche la boîte d'un segment. */
const proches = (a: PointScene, b: PointScene, obstacles: readonly Rect[]): Rect[] =>
  obstacles.filter((r) => r.x1 > Math.min(a.x, b.x) && r.x0 < Math.max(a.x, b.x) && r.z1 > Math.min(a.z, b.z) && r.z0 < Math.max(a.z, b.z));

/** Les tronçons libres d'un segment (échantillonné tous les 50 cm, bouts compris) : ce que les emprises agrandies ne recouvrent pas. */
function rogner(a: PointScene, b: PointScene, obstacles: readonly Rect[]): [PointScene, PointScene][] {
  const autour = proches(a, b, obstacles);
  if (autour.length === 0) return [[a, b]];
  const n = Math.max(1, Math.ceil(ecart(a, b) / PAS_ECHANTILLON_M));
  const point = (i: number): PointScene => ({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n });
  const troncons: [PointScene, PointScene][] = [];
  let debut = -1;
  for (let i = 0; i <= n; i += 1) {
    const p = point(i);
    const libre = !autour.some((r) => dans(p.x, p.z, r));
    if (libre && debut < 0) debut = i;
    if (debut >= 0 && (!libre || i === n)) {
      const fin = libre ? i : i - 1;
      if (fin > debut) troncons.push([point(debut), point(fin)]);
      debut = -1;
    }
  }
  return troncons;
}

const segmentLibre = (a: PointScene, b: PointScene, obstacles: readonly Rect[]): boolean => {
  const [t] = rogner(a, b, obstacles);
  return t !== undefined && ecart(a, b) - ecart(...t) < 1e-6;
};

// ── Tracés ──────────────────────────────────────────────────────────────────────────────────

/** Un point du tracé et sa voie (décalage à droite). */
interface PointVoie extends PointScene {
  readonly voie: number;
}

function traceDe(points: readonly PointScene[]): Trace {
  const cumul = [0];
  for (let i = 1; i < points.length; i += 1) cumul.push(el(cumul, i - 1) + ecart(el(points, i - 1), el(points, i)));
  return { points, cumul, longueur: el(cumul, cumul.length - 1) };
}

/** La trace d'un sens de marche : chaque point décalé de sa voie, à droite. */
function aDroite(points: readonly PointVoie[]): Trace {
  return traceDe(
    points.map((p, i) => {
      const a = el(points, Math.max(0, i - 1));
      const b = el(points, Math.min(points.length - 1, i + 1));
      const l = ecart(a, b) || 1;
      return { x: p.x - ((b.z - a.z) / l) * p.voie, z: p.z + ((b.x - a.x) / l) * p.voie };
    }),
  );
}

/** Une étape d'un itinéraire : un point de l'axe, et la voie de la ligne qui y mène (celle de la première étape ne sert pas). */
interface Etape {
  readonly p: PointScene;
  readonly voie: number;
}

/**
 * Le tracé d'un itinéraire : virages arrondis (un virage qui entrerait dans une emprise reste anguleux), voies prises en dix mètres.
 * `arrets` : le véhicule se remet au milieu à ses deux bouts, pour s'y retourner sans sauter d'une voie à l'autre.
 */
function tracer(etapes: readonly Etape[], obstacles: readonly Rect[], arrets: boolean): PointVoie[] {
  const n = etapes.length - 1;
  const voieDe = (i: number): number => el(etapes, i).voie;
  // La voie à chaque étape : la plus petite des deux lignes ; au milieu à un arrêt.
  const voies = etapes.map((_, i) => (i === 0 || i === n ? (arrets ? 0 : voieDe(Math.max(1, i))) : Math.min(voieDe(i), voieDe(i + 1))));
  const sortie: PointVoie[] = [{ ...el(etapes, 0).p, voie: el(voies, 0) }];
  for (let i = 1; i <= n; i += 1) {
    const a = el(etapes, i - 1).p;
    const p = el(etapes, i).p;
    const la = ecart(a, p) || 1;
    const u = { x: (p.x - a.x) / la, z: (p.z - a.z) / la };
    const change = Math.min(CHANGE_VOIE_M, la / 2);
    for (const s of [change, la - change]) sortie.push({ x: a.x + u.x * s, z: a.z + u.z * s, voie: voieDe(i) });
    const voie = el(voies, i);
    if (i === n) {
      sortie.push({ ...p, voie });
      continue;
    }
    const b = el(etapes, i + 1).p;
    const lb = ecart(p, b) || 1;
    const v = { x: (b.x - p.x) / lb, z: (b.z - p.z) / lb };
    const demi = Math.abs(Math.atan2(u.x * v.z - u.z * v.x, u.x * v.x + u.z * v.z)) / 2;
    const d = Math.min(TANGENTE_MAX_M, COUPE_VIRAGE_M / Math.max(1e-6, Math.sin(demi)), la / 2, lb / 2);
    if (demi < 5e-4 || d < 0.3) {
      sortie.push({ ...p, voie });
      continue;
    }
    // La voie au début et à la fin de la courbe : celle qu'a déjà le véhicule à cette distance du virage.
    const voieA = change <= 0 ? voie : voie + (voieDe(i) - voie) * Math.min(1, d / change);
    const voieB = voie + (voieDe(i + 1) - voie) * Math.min(1, d / Math.min(CHANGE_VOIE_M, lb / 2));
    // Le point de changement de voie qui tomberait dans la courbe laisse la place à celle-ci.
    while (sortie.length > 1 && ecart(el(sortie, sortie.length - 1), p) < d + 1e-6) sortie.pop();
    const courbe: PointVoie[] = [];
    for (let k = 0; k <= ETAPES_VIRAGE; k += 1) {
      const t = k / ETAPES_VIRAGE;
      const m = 1 - t;
      const w = m * m * -d;
      const y = t * t * d;
      courbe.push({ x: p.x + u.x * w + v.x * y, z: p.z + u.z * w + v.z * y, voie: m * m * voieA + 2 * m * t * voie + t * t * voieB });
    }
    if (courbe.every((q) => !obstacles.some((r) => dans(q.x, q.z, r)))) sortie.push(...courbe);
    else sortie.push({ ...p, voie });
  }
  return sortie.filter((q, i) => i === 0 || ecart(q, el(sortie, i - 1)) > 1e-3);
}

const voieMinimale = (points: readonly PointVoie[]): number => points.reduce((m, p, i) => (i === 0 || i === points.length - 1 ? m : Math.min(m, p.voie)), Infinity);

/** Un aller-retour entre les deux bouts de l'itinéraire. */
function allerRetour(id: string, sorte: Trajet['sorte'], etapes: readonly Etape[], obstacles: readonly Rect[], pauses: readonly [number, number], depuisLeBord = false): Trajet {
  const points = tracer(etapes, obstacles, true);
  const voie = voieMinimale(points);
  return { id, sorte, points, voie: Number.isFinite(voie) ? voie : 0, aller: aDroite(points), retour: aDroite([...points].reverse()), pauses, depuisLeBord };
}

const dureeCycle = (t: Trajet, vitesse: number): number => (t.aller.longueur + (t.retour?.longueur ?? 0)) / vitesse + t.pauses[0] + t.pauses[1];

// ── Réseau ──────────────────────────────────────────────────────────────────────────────────

/** Deux voies si la ligne est assez large pour deux véhicules (une route l'est toujours), une seule (au milieu) sinon. */
const voieDe = (l: LigneVoie): number => (l.nature === 'route' || l.largeur >= LARGEUR_DEUX_VOIES_M ? Math.min(VOIE_MAX_M, l.largeur / 4) : 0);

/** Un segment libre d'une ligne. */
interface Seg {
  readonly a: PointScene;
  readonly b: PointScene;
  readonly voie: number;
  readonly ligne: LigneVoie;
}

/**
 * Les nœuds du réseau, en tableaux parallèles (un grand réseau en a des milliers, et le moteur tourne sur un téléphone) : la place de
 * chacun, et l'abscisse (de 0 à 1) qu'il a sur un ou deux segments ; un nœud sur deux segments fait passer de l'un à l'autre.
 */
class Noeuds {
  readonly x: number[] = [];
  readonly z: number[] = [];
  readonly seg1: number[] = [];
  readonly t1: number[] = [];
  readonly seg2: number[] = [];
  readonly t2: number[] = [];
  ajouter(x: number, z: number, seg1: number, t1: number, seg2 = -1, t2 = 0): number {
    this.x.push(x);
    this.z.push(z);
    this.seg1.push(seg1);
    this.t1.push(t1);
    this.seg2.push(seg2);
    return this.t2.push(t2) - 1;
  }
  point(n: number): PointScene {
    return { x: el(this.x, n), z: el(this.z, n) };
  }
}

interface Bout {
  readonly n: number;
  joint: boolean;
}
interface Reseau {
  readonly segments: readonly Seg[];
  readonly noeuds: Noeuds;
  /** Les deux bouts d'un segment (leurs nœuds), et si quelque chose s'y raccorde. */
  readonly bouts: readonly (readonly [Bout, Bout])[];
  /** Le réseau de chaque segment, et ceux où au moins deux lignes se raccordent. */
  readonly composante: (segment: number) => number;
  readonly raccordees: ReadonlySet<number>;
}

/**
 * Les routes et les chemins en réseau : segments rognés aux emprises (marge d'un véhicule et de sa voie ; sans voie si elle ne tient
 * pas), bouts raccordés à moins de 3 m du bord d'une autre ligne, et un nœud à chaque croisement et à chaque jonction (à 60 cm près).
 */
function* reseauDe(lignes: readonly LigneVoie[], e: EntreeCirculation): Generator<undefined, Reseau> {
  const parMarge = new Map<number, Rect[]>();
  const obstacles = (voie: number): Rect[] => {
    const connus = parMarge.get(voie) ?? emprises(e, MARGE_M + voie);
    parMarge.set(voie, connus);
    return connus;
  };
  const segments: Seg[] = [];
  const total = (t: readonly (readonly [PointScene, PointScene])[]): number => t.reduce((s, [a, b]) => s + ecart(a, b), 0);
  for (const ligne of lignes) {
    const troncons = (voie: number) => ligne.points.slice(1).flatMap((b, i) => rogner(el(ligne.points, i), b, obstacles(voie)));
    const auMilieu = troncons(0);
    const large = voieDe(ligne);
    const deuxVoies = large > 0 ? troncons(large) : [];
    const voie = large > 0 && total(deuxVoies) > total(auMilieu) - PAS_ECHANTILLON_M ? large : 0;
    for (const [a, b] of voie > 0 ? deuxVoies : auMilieu) segments.push({ a, b, voie, ligne });
    const autres = lignes.filter((l) => l !== ligne);
    for (const p of [el(ligne.points, 0), el(ligne.points, ligne.points.length - 1)]) {
      const r = raccord(p, autres);
      if (r !== null && r.d > 1e-3 && segmentLibre(p, r.q, obstacles(0))) segments.push({ a: p, b: r.q, voie: Math.min(voie, voieDe(r.ligne)), ligne });
    }
    yield;
  }
  const noeuds = new Noeuds();
  const parent = segments.map((_, i) => i);
  const racine = (i: number): number => {
    let r = i;
    while (el(parent, r) !== r) r = el(parent, r);
    parent[i] = r;
    return r;
  };
  const bouts = segments.map(({ a, b }, i): readonly [Bout, Bout] => [{ n: noeuds.ajouter(a.x, a.z, i, 0), joint: false }, { n: noeuds.ajouter(b.x, b.z, i, 1), joint: false }]);
  /** Les bouts du segment `j` posés sur le segment `i` (jonction en T, ou bout à bout) s'y raccordent. */
  const poserBouts = (i: number, j: number): void => {
    const si = segments[i];
    const sj = segments[j];
    if (si === undefined || sj === undefined) return;
    const { a, b } = si;
    const { a: c, b: d } = sj;
    const [rx, rz] = [b.x - a.x, b.z - a.z];
    const l2 = rx * rx + rz * rz;
    for (let k = 0; k < 2; k += 1) {
      const p = k === 0 ? c : d;
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * rx + (p.z - a.z) * rz) / l2));
      const ex = p.x - a.x - rx * t;
      const ez = p.z - a.z - rz * t;
      // Un seul écart trop grand suffit : la racine (chère) n'est calculée que de près.
      if (Math.abs(ex) > TOLERANCE_NOEUD_M || Math.abs(ez) > TOLERANCE_NOEUD_M || Math.hypot(ex, ez) > TOLERANCE_NOEUD_M) continue;
      noeuds.ajouter(p.x, p.z, j, k, i, t);
      (k === 0 ? el(bouts, j)[0] : el(bouts, j)[1]).joint = true;
      parent[racine(i)] = racine(j);
    }
  };
  /** Deux segments qui se croisent franchement partagent un nœud. */
  const croiser = (i: number, j: number): void => {
    const si = segments[i];
    const sj = segments[j];
    if (si === undefined || sj === undefined) return;
    const { a, b } = si;
    const { a: c, b: d } = sj;
    const [rx, rz, sx, sz] = [b.x - a.x, b.z - a.z, d.x - c.x, d.z - c.z];
    const den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-9) return;
    const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
    const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
    if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return;
    noeuds.ajouter(a.x + rx * t, a.z + rz * t, i, t, j, u);
    parent[racine(i)] = racine(j);
  };
  // Balayage d'ouest en est : un segment n'est comparé qu'à ceux dont la boîte touche la sienne.
  const boites = segments
    .map(({ a, b }, i) => ({ i, x0: Math.min(a.x, b.x) - TOLERANCE_NOEUD_M, x1: Math.max(a.x, b.x) + TOLERANCE_NOEUD_M, z0: Math.min(a.z, b.z) - TOLERANCE_NOEUD_M, z1: Math.max(a.z, b.z) + TOLERANCE_NOEUD_M }))
    .sort((p, q) => p.x0 - q.x0);
  for (const [k, p] of boites.entries()) {
    if (k % 64 === 63) yield;
    for (let m = k + 1; m < boites.length; m += 1) {
      const q = boites[m];
      if (q === undefined || q.x0 > p.x1) break;
      if (q.z0 > p.z1 || q.z1 < p.z0) continue;
      poserBouts(p.i, q.i);
      poserBouts(q.i, p.i);
      croiser(p.i, q.i);
    }
  }
  const lignesDuReseau = new Map<number, Set<string>>();
  segments.forEach(({ ligne }, i) => {
    lignesDuReseau.set(racine(i), (lignesDuReseau.get(racine(i)) ?? new Set()).add(ligne.id));
  });
  return { segments, noeuds, bouts, composante: racine, raccordees: new Set([...lignesDuReseau].flatMap(([r, ids]) => (ids.size > 1 ? [r] : []))) };
}

/** Un arrêt sur le réseau : un point d'un segment. */
interface Arret {
  readonly segment: number;
  readonly p: PointScene;
  readonly d: number;
}

/** Le réseau prêt à parcourir : les nœuds de chaque segment, dans l'ordre, et le rang de chaque nœud sur le ou les siens. */
interface Graphe {
  readonly reseau: Reseau;
  readonly chaines: readonly (readonly number[])[];
  readonly rang1: Int32Array;
  readonly rang2: Int32Array;
}

function grapheDe(reseau: Reseau): Graphe {
  const { seg1, t1, seg2, t2 } = reseau.noeuds;
  const chaines: number[][] = reseau.segments.map(() => []);
  for (let n = 0; n < seg1.length; n += 1) {
    el(chaines, el(seg1, n)).push(n);
    if (el(seg2, n) >= 0) el(chaines, el(seg2, n)).push(n);
  }
  const [rang1, rang2] = [new Int32Array(seg1.length), new Int32Array(seg1.length)];
  const t = new Float64Array(seg1.length);
  chaines.forEach((chaine, i) => {
    for (const n of chaine) t[n] = (seg1[n] === i ? t1[n] : t2[n]) ?? 0;
    chaine.sort((p, q) => (t[p] ?? 0) - (t[q] ?? 0));
    for (let k = 0; k < chaine.length; k += 1) {
      const n = el(chaine, k);
      if (seg1[n] === i) rang1[n] = k;
      else rang2[n] = k;
    }
  });
  return { reseau, chaines, rang1, rang2 };
}

/**
 * T177 : le tas et la recherche lisent leurs nombres par `nb`, non par `el` : appelé sur des tableaux de toutes sortes, `el` coûte à
 * la machine virtuelle. Les indices y sont bornés par la boucle qui les fait.
 */
const nb = (t: readonly number[], i: number): number => t[i] ?? 0;

/** Un tas binaire : le plus petit poids d'abord. */
class Tas {
  private readonly noeuds: number[] = [];
  private readonly poids: number[] = [];
  ajouter(n: number, p: number): void {
    let i = this.noeuds.length;
    while (i > 0) {
      const haut = (i - 1) >> 1;
      if (nb(this.poids, haut) <= p) break;
      this.noeuds[i] = nb(this.noeuds, haut);
      this.poids[i] = nb(this.poids, haut);
      i = haut;
    }
    this.noeuds[i] = n;
    this.poids[i] = p;
  }
  retirer(): number | undefined {
    const premier = this.noeuds[0];
    const n = this.noeuds.pop();
    const p = this.poids.pop();
    const taille = this.noeuds.length;
    if (n === undefined || p === undefined || taille === 0) return premier;
    let i = 0;
    for (;;) {
      let bas = 2 * i + 1;
      if (bas >= taille) break;
      if (bas + 1 < taille && nb(this.poids, bas + 1) < nb(this.poids, bas)) bas += 1;
      if (nb(this.poids, bas) >= p) break;
      this.noeuds[i] = nb(this.noeuds, bas);
      this.poids[i] = nb(this.poids, bas);
      i = bas;
    }
    this.noeuds[i] = n;
    this.poids[i] = p;
    return premier;
  }
}

/** Le plus court itinéraire (en mètres) d'un nœud à un autre, ou null (A* : la distance à vol d'oiseau guide la recherche). */
function plusCourt(g: Graphe, depart: number, arrivee: number): Etape[] | null {
  const { noeuds, segments } = g.reseau;
  const { x, z } = noeuds;
  const [bx, bz] = [el(x, arrivee), el(z, arrivee)];
  const dist = new Float64Array(x.length).fill(Infinity);
  const depuis = new Int32Array(x.length).fill(-1);
  const voies = new Float64Array(x.length);
  const fait = new Uint8Array(x.length);
  const tas = new Tas();
  dist[depart] = 0;
  tas.ajouter(depart, 0);
  /** Les voisins de `u` sur un segment : le nœud d'avant et celui d'après. */
  const voir = (u: number, segment: number, rang: number): void => {
    const chaine = g.chaines[segment] ?? [];
    for (let k = rang - 1; k <= rang + 1; k += 2) {
      const n = chaine[k];
      if (n === undefined || fait[n] === 1) continue;
      const d = (dist[u] ?? 0) + Math.hypot(nb(x, n) - nb(x, u), nb(z, n) - nb(z, u));
      if (d >= (dist[n] ?? 0) - 1e-9) continue;
      dist[n] = d;
      depuis[n] = u;
      voies[n] = segments[segment]?.voie ?? 0;
      tas.ajouter(n, d + Math.hypot(nb(x, n) - bx, nb(z, n) - bz));
    }
  };
  for (let u = tas.retirer(); u !== undefined && u !== arrivee; u = tas.retirer()) {
    if (fait[u] === 1) continue;
    fait[u] = 1;
    voir(u, el(noeuds.seg1, u), g.rang1[u] ?? 0);
    if (el(noeuds.seg2, u) >= 0) voir(u, el(noeuds.seg2, u), g.rang2[u] ?? 0);
  }
  if (!Number.isFinite(dist[arrivee])) return null;
  const suite: Etape[] = [];
  for (let n = arrivee; n >= 0; n = depuis[n] ?? -1) suite.unshift({ p: noeuds.point(n), voie: voies[n] ?? 0 });
  // Une jonction a parfois plusieurs nœuds, à quelques centimètres : un seul reste, sans quoi le virage n'aurait pas la place de s'arrondir.
  const etapes: Etape[] = [];
  suite.forEach((e, i) => {
    const avant = etapes[etapes.length - 1];
    if (avant === undefined || ecart(avant.p, e.p) > TOLERANCE_NOEUD_M) etapes.push(e);
    else if (i === suite.length - 1 && etapes.length > 1) etapes[etapes.length - 1] = { p: e.p, voie: avant.voie };
  });
  return etapes.length < 2 ? null : etapes;
}

// ── Destinations ────────────────────────────────────────────────────────────────────────────

type Batiment = EntreeCirculation['batiments'][number];

/** La boîte du segment passe-t-elle à moins de `d` de `p` ? (Rejet rapide.) */
const pres = ({ a, b }: Seg, p: PointScene, d: number): boolean =>
  Math.min(a.x, b.x) <= p.x + d && Math.max(a.x, b.x) >= p.x - d && Math.min(a.z, b.z) <= p.z + d && Math.max(a.z, b.z) >= p.z - d;

/** Le point du segment le plus proche de `p`. */
function surSegment({ a, b }: Seg, segment: number, p: PointScene): Arret {
  const { d, q } = plusProche(p, [a, b]);
  return { segment, p: q, d };
}

/**
 * Où un tracteur s'arrête pour ce bâtiment : sur un chemin, au plus près de sa façade (15 m au plus) ; dans une serre qu'un chemin
 * traverse, sous le toit, au plus près de son milieu.
 */
function desserte(b: Batiment, segments: readonly Seg[], utiles: readonly number[]): Arret | null {
  let dedans: Arret | null = null;
  let dehors: Arret | null = null;
  const emprise = rect(b.x, b.z, b.largeur, b.profondeur, b.angle);
  const aFacade = (p: PointScene): number => {
    const dx = Math.abs((p.x - b.x) * emprise.c - (p.z - b.z) * emprise.s) - emprise.hx;
    const dz = Math.abs((p.x - b.x) * emprise.s + (p.z - b.z) * emprise.c) - emprise.hz;
    return Math.hypot(Math.max(0, dx), Math.max(0, dz));
  };
  const portee = Math.hypot(emprise.hx, emprise.hz) + DESSERTE_M;
  for (const segment of utiles) {
    const seg = el(segments, segment);
    if (!pres(seg, b, portee)) continue;
    const milieu = surSegment(seg, segment, b);
    if (dans(milieu.p.x, milieu.p.z, emprise)) {
      if (dedans === null || milieu.d < dedans.d) dedans = milieu;
      continue;
    }
    if (milieu.d > portee) continue;
    // Tous les mètres, de part et d'autre du point le plus proche du centre.
    const { a, b: c } = seg;
    const l = ecart(a, c);
    const s0 = ecart(a, milieu.p);
    for (let s = Math.max(0, s0 - portee); ; s = Math.min(l, s + 1)) {
      const p = { x: a.x + ((c.x - a.x) * s) / l, z: a.z + ((c.z - a.z) * s) / l };
      const d = aFacade(p);
      if (d <= DESSERTE_M && (dehors === null || d < dehors.d - 1e-6)) dehors = { segment, p, d };
      if (s >= l || s > s0 + portee) break;
    }
  }
  return dedans ?? dehors;
}

/** Les places possibles devant le magasin : trois par façade, à 2,90 m d'elle. */
function placesDuMagasin(m: Batiment): PointScene[] {
  const c = Math.cos(m.angle);
  const s = Math.sin(m.angle);
  const local = (dx: number, dz: number): PointScene => ({ x: m.x + dx * c + dz * s, z: m.z - dx * s + dz * c });
  return [0, -1 / 3, 1 / 3].flatMap((f) =>
    [1, -1].flatMap((sens) => [local(f * m.largeur, sens * (m.profondeur / 2 + ARRET_MAGASIN_M)), local(sens * (m.largeur / 2 + ARRET_MAGASIN_M), f * m.profondeur)]),
  );
}

/** Où quitter le réseau pour le magasin, et la place où s'arrêter : le plus court accès qui ne traverse rien (25 m au plus). */
function accesMagasin(m: Batiment, segments: readonly Seg[], utiles: readonly number[], obstacles: readonly Rect[]): (Arret & { readonly place: PointScene }) | null {
  let meilleur: (Arret & { readonly place: PointScene }) | null = null;
  const portee = Math.hypot(m.largeur, m.profondeur) / 2 + ARRET_MAGASIN_M + ACCES_MAGASIN_M;
  const autour = utiles.filter((i) => pres(el(segments, i), m, portee));
  for (const place of placesDuMagasin(m)) {
    for (const segment of autour) {
      const k = surSegment(el(segments, segment), segment, place);
      if (k.d <= ACCES_MAGASIN_M && (meilleur === null || k.d < meilleur.d - 1e-6) && segmentLibre(k.p, place, obstacles)) meilleur = { ...k, place };
    }
  }
  return meilleur;
}

/** Les routes mises bout à bout (deux bouts à moins de 3 m), de la plus longue à la plus courte. */
function routesDe(lignes: readonly LigneVoie[]): LigneVoie[] {
  const reste = lignes.filter((l) => l.nature === 'route');
  const chaines: LigneVoie[] = [];
  for (let l = reste.shift(); l !== undefined; l = reste.shift()) {
    let chaine = l;
    for (;;) {
      const bout = el(chaine.points, chaine.points.length - 1);
      const debut = el(chaine.points, 0);
      const pres = (p: PointScene, q: PointScene): boolean => ecart(p, q) < 3;
      const i = reste.findIndex((o) => [el(o.points, 0), el(o.points, o.points.length - 1)].some((p) => pres(p, bout) || pres(p, debut)));
      if (i < 0) break;
      const [suite] = reste.splice(i, 1);
      if (suite === undefined) break;
      const [s0, s1] = [el(suite.points, 0), el(suite.points, suite.points.length - 1)];
      const auBout = pres(s0, bout) || pres(s1, bout);
      const avant = auBout ? chaine.points : [...chaine.points].reverse();
      const jonction = auBout ? bout : debut;
      chaine = { ...chaine, largeur: Math.min(chaine.largeur, suite.largeur), points: [...avant, ...(pres(s0, jonction) ? suite.points : [...suite.points].reverse())].filter((p, k, t) => k === 0 || ecart(p, el(t, k - 1)) > 0.05) };
    }
    chaines.push(chaine);
  }
  const longueur = (l: LigneVoie): number => traceDe(l.points).longueur;
  return chaines.sort((a, b) => longueur(b) - longueur(a));
}

// ── Clé ─────────────────────────────────────────────────────────────────────────────────────

const r3 = (x: number): string => String(Math.round(x * 1000));

/**
 * Une clé de ce qui détermine la circulation : la graine, les emprises (bâtiments et allées des serres, planches placées, socles), les
 * chemins et leur nature. Elle ne change pas pour un nom, une couleur, une culture ou une semaine : le moteur n'est relancé que si elle change.
 */
export function cleCirculation(e: EntreeCirculation, graine: string): string {
  const morceaux: string[] = [graine];
  for (const b of e.batiments) {
    morceaux.push(`b${b.type === 'magasin' ? 'm' : ''}${r3(b.x)},${r3(b.z)},${r3(b.largeur)},${r3(b.profondeur)},${r3(b.angle)}`);
    if (b.allees !== undefined && b.allees.length > 0) morceaux.push(`a${[...b.allees, ...(b.largeursAllees ?? [b.largeurAllee ?? 0])].map(r3).join(',')}`);
    for (const p of b.parties ?? []) morceaux.push(`p${r3(p.x)},${r3(p.z)},${r3(p.largeur)},${r3(p.profondeur)}`);
  }
  for (const v of e.volumes) if (v.placee) morceaux.push(`v${r3(v.x)},${r3(v.z)},${r3(v.longueur)},${r3(v.largeur)},${r3(v.angle)}`);
  for (const s of e.socles) morceaux.push(`s${r3(s.x)},${r3(s.z)},${r3(s.largeur)},${r3(s.profondeur)},${r3(s.angle)}${s.contour === null || s.contour === undefined ? '' : s.contour.map((p) => `${r3(p.x)}:${r3(p.z)}`).join(';')}`);
  for (const c of e.chemins ?? []) {
    morceaux.push(`c${(c.nature ?? 'chemin').charAt(0)}${r3(c.largeur)}`);
    for (const g of c.segments) morceaux.push(`${r3(g.cx)},${r3(g.cz)},${r3(g.longueur)},${r3(g.angle)}`);
  }
  return morceaux.join('|');
}

// ── Génération ──────────────────────────────────────────────────────────────────────────────

const borne = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/**
 * Les véhicules et leurs trajets pour une ferme : pur, déterministe selon la graine. T135 : par étapes de quelques millisecondes au plus
 * sur un téléphone, entre lesquelles l'appelant peut rendre la main (./preparation-ferme.ts).
 */
export function* etapesCirculation(entree: EntreeCirculation, graine: string): Generator<undefined, Circulation> {
  const trajets: Trajet[] = [];
  const vehicules: Vehicule[] = [];
  const lignes = lignesDe(entree.chemins ?? []).filter((l) => l.nature !== 'piste');
  if (lignes.length === 0) return { trajets, vehicules, route: null };
  const hasard = tirage(graineDe(graine));
  const teinte = (): number => Math.floor(hasard() * 60);
  const surface = surfaceDeFerme(entree, lignes);
  const nTracteurs = borne(2 + Math.floor(surface / 15000), 2, 4);
  const nVoitures = borne(2 + Math.floor(surface / 10000), 2, 5);
  const obstacles = emprises(entree, MARGE_M);
  const reseau = yield* reseauDe(lignes, entree);
  const routes = routesDe(lignes);

  // Les destinations : les bâtiments desservis par un chemin raccordé, et l'accès au magasin depuis le réseau d'où viennent les voitures.
  const { segments, noeuds, composante } = reseau;
  const tous = segments.map((_, i) => i);
  const utiles = tous.filter((i) => reseau.raccordees.has(composante(i)));
  const chemins = utiles.filter((i) => el(segments, i).ligne.nature === 'chemin');
  const dessertes: Arret[] = [];
  for (const b of entree.batiments) {
    const d = desserte(b, segments, chemins);
    if (d !== null && dessertes.length < DESTINATIONS_MAX) dessertes.push(d);
    yield;
  }
  // Les bouts d'où l'on vient : ceux de la route la plus longue qui mène quelque part ; sans route, les bouts libres des chemins.
  const finales = tous.flatMap((i) => el(reseau.bouts, i).map((x) => ({ ...x, segment: i, p: noeuds.point(x.n) })));
  const entrees = routes.length > 0 ? routes.map((r) => [el(r.points, 0), el(r.points, r.points.length - 1)].flatMap((p) => finales.find((x) => ecart(p, x.p) <= TOLERANCE_NOEUD_M) ?? [])) : [finales.filter((x) => !x.joint)];
  const magasin = entree.batiments.find((b) => b.type === 'magasin');
  const depuisEntree = new Set(entrees.flat().map((x) => composante(x.segment)));
  const carrossables = (routes.length > 0 ? tous : utiles).filter((i) => depuisEntree.has(composante(i)));
  const acces = magasin === undefined ? null : accesMagasin(magasin, segments, carrossables, obstacles);
  // Chaque arrêt devient un nœud de son segment.
  const numeros = [...dessertes, ...(acces === null ? [] : [acces])].map(({ segment, p }) => noeuds.ajouter(p.x, p.z, segment, ecart(el(segments, segment).a, p) / ecart(el(segments, segment).a, el(segments, segment).b)));
  yield;
  const graphe = grapheDe(reseau);
  yield;

  // Tracteurs : le plus court trajet entre deux destinations, tirées sans remise tant qu'il en reste.
  const paires = dessertes.flatMap((s, i) => dessertes.slice(i + 1).flatMap((t, k) => (composante(s.segment) === composante(t.segment) && ecart(s.p, t.p) >= TRAJET_MIN_M ? [[i, i + 1 + k] as const] : [])));
  let restantes = [...paires];
  const departTracteurs = hasard();
  for (let k = 0; k < nTracteurs && paires.length > 0; k += 1) {
    if (restantes.length === 0) restantes = [...paires];
    const [paire] = restantes.splice(Math.floor(hasard() * restantes.length), 1);
    if (paire === undefined) break;
    const id = `chemin-${paire.join('-')}`;
    let t = trajets.find((x) => x.id === id);
    if (t === undefined) {
      const itineraire = plusCourt(graphe, el(numeros, paire[0]), el(numeros, paire[1]));
      yield;
      if (itineraire === null) continue;
      t = allerRetour(id, 'chemin', itineraire, obstacles, [5, 5]);
      trajets.push(t);
      yield;
    }
    vehicules.push({ id: `tracteur-${String(k)}`, sorte: 'tracteur', trajet: id, vitesse: VITESSE_TRACTEUR, decalage: (departTracteurs + k / nTracteurs) * dureeCycle(t, VITESSE_TRACTEUR), versMagasin: false, teinte: teinte() });
  }

  // Voitures du magasin : du bord de la ferme à la place devant la façade, et retour. Deux au plus, à un demi-tour de cycle l'une de l'autre.
  if (acces !== null) {
    const ici = composante(acces.segment);
    const atteints = entrees.map((bouts) => bouts.filter((x) => composante(x.segment) === ici)).find((bouts) => bouts.length > 0) ?? [];
    // Sans route, on vient du bout de chemin le plus éloigné ; par la route, d'un de ses deux bouts.
    const loin = (x: { readonly p: PointScene }): number => ecart(x.p, acces.p);
    const parEloignement = [...atteints].sort((p, q) => loin(q) - loin(p));
    // T131 : une route qui finit au pied du magasin n'offre qu'un bout d'où venir, l'autre (de là, la voiture n'aurait rien à rouler).
    const auLarge = atteints.filter((x) => loin(x) > ACCES_MAGASIN_M);
    const bouts = auLarge.length > 0 ? auLarge : parEloignement.slice(0, 1);
    const depart = routes.length > 0 ? bouts[Math.floor(hasard() * bouts.length)] : parEloignement[0];
    const etapes = depart === undefined ? null : plusCourt(graphe, depart.n, el(numeros, dessertes.length));
    yield;
    if (etapes !== null) {
      const t = allerRetour('magasin', 'magasin', [...etapes, { p: acces.place, voie: 0 }], obstacles, [4, 8], true);
      trajets.push(t);
      const vitesse = VITESSE_VOITURE - 0.5;
      const cycle = dureeCycle(t, vitesse);
      const avance = hasard() * cycle;
      const n = nVoitures >= 4 ? 2 : 1;
      for (let k = 0; k < n; k += 1) vehicules.push({ id: `voiture-magasin-${String(k)}`, sorte: 'voiture', trajet: t.id, vitesse, decalage: avance + (k / n) * cycle, versMagasin: true, teinte: teinte() });
      yield;
    }
  }

  // Voitures de passage : la plus longue route, dans les deux sens, chacune à sa droite, espacées régulièrement.
  const route = routes[0];
  if (route !== undefined) {
    const n = Math.max(2, nVoitures - vehicules.filter((v) => v.versMagasin).length);
    const voie = voieDe(route);
    const etapes = route.points.map((p) => ({ p, voie }));
    for (const [s, sens] of [etapes, [...etapes].reverse()].entries()) {
      yield;
      const points = tracer(sens, obstacles, false);
      const aller = aDroite(points);
      // Quelque chose empiète sur cette voie : personne n'y passe.
      if (!aller.points.slice(1).every((b, i) => segmentLibre(el(aller.points, i), b, obstacles))) continue;
      const t: Trajet = { id: `route-${String(s)}`, sorte: 'route', points, voie, aller, retour: null, pauses: [0, 0], depuisLeBord: true };
      trajets.push(t);
      const surCetteVoie = s === 0 ? Math.ceil(n / 2) : Math.floor(n / 2);
      const avance = hasard();
      for (let k = 0; k < surCetteVoie; k += 1) {
        vehicules.push({ id: `voiture-${String(s)}-${String(k)}`, sorte: 'voiture', trajet: t.id, vitesse: VITESSE_VOITURE, decalage: (avance + (k + 0.3 * hasard()) / surCetteVoie) * dureeCycle(t, VITESSE_VOITURE), versMagasin: false, teinte: teinte() });
      }
    }
  }
  return { trajets, vehicules, route: null };
}

/** Comme `etapesCirculation`, d'un trait. */
export function genererCirculation(entree: EntreeCirculation, graine: string): Circulation {
  const travail = etapesCirculation(entree, graine);
  for (;;) {
    const pas = travail.next();
    if (pas.done === true) return pas.value;
  }
}

// ── État d'un véhicule ──────────────────────────────────────────────────────────────────────

/** Le point à l'abscisse `s` de la trace (bornée à ses bouts), écrit dans `sortie`. */
function pointA(t: Trace, s: number, sortie: { x: number; z: number }): void {
  const abscisse = borne(s, 0, t.longueur);
  let bas = 0;
  let haut = t.cumul.length - 2;
  while (bas < haut) {
    const milieu = (bas + haut + 1) >> 1;
    if (el(t.cumul, milieu) <= abscisse) bas = milieu;
    else haut = milieu - 1;
  }
  const a = el(t.points, bas);
  const b = el(t.points, bas + 1);
  const l = el(t.cumul, bas + 1) - el(t.cumul, bas);
  const u = l > 0 ? (abscisse - el(t.cumul, bas)) / l : 0;
  sortie.x = a.x + (b.x - a.x) * u;
  sortie.z = a.z + (b.z - a.z) * u;
}

/** Distance (m) de regard pour lisser le cap dans les virages. */
const VISEE_M = 1.4;
const tamponA = { x: 0, z: 0 };
const tamponB = { x: 0, z: 0 };

/** Le cap (radians) à l'abscisse `s`, lissé : la direction de la corde entre deux points proches, de part et d'autre. */
function capA(t: Trace, s: number): number {
  pointA(t, s + VISEE_M, tamponA);
  pointA(t, s - VISEE_M, tamponB);
  return Math.atan2(tamponA.x - tamponB.x, tamponA.z - tamponB.z);
}

const lisseTour = (u: number): number => u * u * (3 - 2 * u);
/** Durée (s) d'un demi-tour sur place, juste avant de repartir. */
const DEMI_TOUR_S = 3;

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
  sortie.x = 0;
  sortie.z = 0;
  sortie.cap = 0;
  sortie.echelle = 1;
  if (t === undefined) return sortie;
  let u = Math.max(0, tempsS + v.decalage) % dureeCycle(t, v.vitesse);
  const allerS = t.aller.longueur / v.vitesse;
  let trace = t.aller;
  let s = u * v.vitesse;
  if (t.retour !== null && u >= allerS) {
    // Pause à l'arrivée, retour, pause au départ : le demi-tour se fait dans les dernières secondes de la pause.
    u -= allerS;
    const retourS = t.retour.longueur / v.vitesse;
    const auBout = u < t.pauses[1];
    const enPause = auBout ? u : u - t.pauses[1] - retourS;
    if (enPause >= 0) {
      const [fini, repart, pause] = auBout ? [t.aller, t.retour, t.pauses[1]] : [t.retour, t.aller, t.pauses[0]];
      const depart = capA(fini, fini.longueur);
      const tourne = (((capA(repart, 0) - depart) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const duree = Math.min(DEMI_TOUR_S, pause);
      pointA(fini, fini.longueur, sortie);
      sortie.cap = depart + tourne * lisseTour(borne((enPause - pause + duree) / duree, 0, 1));
      if (t.depuisLeBord && !auBout) sortie.echelle = 0;
      return sortie;
    }
    trace = t.retour;
    s = (u - t.pauses[1]) * v.vitesse;
  }
  pointA(trace, s, sortie);
  sortie.cap = capA(trace, s);
  if (t.depuisLeBord) {
    const duDepart = trace === t.aller ? s : Infinity;
    const duBout = trace === t.retour || t.retour === null ? trace.longueur - s : Infinity;
    sortie.echelle = borne(Math.min(duDepart, duBout) / NAISSANCE_M, 0, 1);
  }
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
