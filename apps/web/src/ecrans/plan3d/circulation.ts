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

interface Arete {
  readonly a: number;
  readonly b: number;
  readonly voie: number;
  readonly ligne: LigneVoie;
}
interface Lien {
  readonly n: number;
  readonly voie: number;
  readonly l: number;
}
interface Reseau {
  readonly noeuds: PointScene[];
  readonly aretes: readonly Arete[];
  /** Le réseau de chaque nœud, et ceux où au moins deux lignes se raccordent. */
  readonly composante: (noeud: number) => number;
  readonly raccordees: ReadonlySet<number>;
}

interface Seg {
  readonly a: PointScene;
  readonly b: PointScene;
  readonly voie: number;
  readonly ligne: LigneVoie;
}

/**
 * Les routes et les chemins en réseau : segments rognés aux emprises (marge d'un véhicule et de sa voie ; sans voie si elle ne tient
 * pas), bouts raccordés à moins de 3 m, coupés aux croisements et aux jonctions en T, nœuds fusionnés à 60 cm (grille de hachage).
 */
function reseauDe(lignes: readonly LigneVoie[], e: EntreeCirculation): Reseau {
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
  }
  const noeuds: PointScene[] = [];
  const parent: number[] = [];
  const racine = (i: number): number => {
    let r = i;
    while (el(parent, r) !== r) r = el(parent, r);
    parent[i] = r;
    return r;
  };
  const grille = new Map<string, number[]>();
  const cellule = (x: number): number => Math.floor(x / TOLERANCE_NOEUD_M);
  const noeud = (p: PointScene): number => {
    const cx = cellule(p.x);
    const cz = cellule(p.z);
    for (let i = cx - 1; i <= cx + 1; i += 1) {
      for (let j = cz - 1; j <= cz + 1; j += 1) {
        for (const k of grille.get(`${String(i)},${String(j)}`) ?? []) if (ecart(el(noeuds, k), p) <= TOLERANCE_NOEUD_M) return k;
      }
    }
    noeuds.push(p);
    parent.push(noeuds.length - 1);
    const cle = `${String(cx)},${String(cz)}`;
    grille.set(cle, [...(grille.get(cle) ?? []), noeuds.length - 1]);
    return noeuds.length - 1;
  };
  const boites = segments.map(({ a, b }) => [Math.min(a.x, b.x) - TOLERANCE_NOEUD_M, Math.max(a.x, b.x) + TOLERANCE_NOEUD_M, Math.min(a.z, b.z) - TOLERANCE_NOEUD_M, Math.max(a.z, b.z) + TOLERANCE_NOEUD_M] as const);
  const aretes: Arete[] = [];
  segments.forEach(({ a, b, voie, ligne }, i) => {
    const [x0, x1, z0, z1] = el(boites, i);
    const l2 = ecart(a, b) ** 2;
    const coupes = new Set<number>([0, 1]);
    segments.forEach(({ a: c, b: d }, j) => {
      const [u0, u1, w0, w1] = el(boites, j);
      if (i === j || u1 < x0 || u0 > x1 || w1 < z0 || w0 > z1) return;
      // Une extrémité de l'autre segment posée sur celui-ci (jonction en T).
      for (const p of [c, d]) {
        const t = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2;
        if (t > 0 && t < 1 && ecart(p, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }) <= TOLERANCE_NOEUD_M) coupes.add(t);
      }
      // Croisement franc.
      const [rx, rz, sx, sz] = [b.x - a.x, b.z - a.z, d.x - c.x, d.z - c.z];
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-9) return;
      const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
      const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
      if (t > 0 && t < 1 && u > 0 && u < 1) coupes.add(t);
    });
    const ns = [...coupes].sort((p, q) => p - q).map((t) => noeud({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }));
    ns.slice(1).forEach((n, k) => {
      const m = el(ns, k);
      if (m === n) return;
      aretes.push({ a: m, b: n, voie, ligne });
      parent[racine(m)] = racine(n);
    });
  });
  const lignesDuReseau = new Map<number, Set<string>>();
  for (const r of aretes) lignesDuReseau.set(racine(r.a), (lignesDuReseau.get(racine(r.a)) ?? new Set()).add(r.ligne.id));
  return { noeuds, aretes, composante: racine, raccordees: new Set([...lignesDuReseau].flatMap(([r, ids]) => (ids.size > 1 ? [r] : []))) };
}

/** Un arrêt sur le réseau : un point d'une arête. */
interface Arret {
  readonly arete: Arete;
  readonly p: PointScene;
  readonly d: number;
}

/** Le réseau et ses arrêts en graphe : chaque arête est coupée à ses arrêts, chacun devient un nœud (rendu dans l'ordre reçu). */
function grapheAvec(r: Reseau, arrets: readonly Arret[]): { readonly noeuds: readonly PointScene[]; readonly voisins: readonly Lien[][]; readonly numeros: readonly number[] } {
  const noeuds = [...r.noeuds];
  const voisins: Lien[][] = noeuds.map(() => []);
  const relier = (a: number, b: number, voie: number): void => {
    const l = ecart(el(noeuds, a), el(noeuds, b));
    el(voisins, a).push({ n: b, voie, l });
    el(voisins, b).push({ n: a, voie, l });
  };
  const parArete = new Map<Arete, number[]>();
  const numeros = arrets.map((s) => {
    noeuds.push(s.p);
    voisins.push([]);
    parArete.set(s.arete, [...(parArete.get(s.arete) ?? []), noeuds.length - 1]);
    return noeuds.length - 1;
  });
  for (const arete of r.aretes) {
    const depart = el(noeuds, arete.a);
    const suite = [arete.a, ...(parArete.get(arete) ?? []).sort((i, j) => ecart(depart, el(noeuds, i)) - ecart(depart, el(noeuds, j))), arete.b];
    suite.slice(1).forEach((n, i) => {
      relier(el(suite, i), n, arete.voie);
    });
  }
  return { noeuds, voisins, numeros };
}
type Graphe = ReturnType<typeof grapheAvec>;

/** Le plus court chemin (en mètres) d'un nœud à tous les autres : longueurs, et le nœud et la voie d'où l'on vient (Dijkstra sur un petit graphe). */
function plusCourts(g: Graphe, depart: number): { readonly dist: readonly number[]; readonly itineraire: (arrivee: number) => Etape[] } {
  const dist = g.noeuds.map(() => Infinity);
  const depuis = new Map<number, Lien>();
  const fait = new Set<number>();
  dist[depart] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < dist.length; i += 1) if (Number.isFinite(el(dist, i)) && !fait.has(i) && (u < 0 || el(dist, i) < el(dist, u))) u = i;
    if (u < 0) break;
    fait.add(u);
    for (const v of el(g.voisins, u)) {
      const d = el(dist, u) + v.l;
      if (d < el(dist, v.n) - 1e-9) {
        dist[v.n] = d;
        depuis.set(v.n, { n: u, voie: v.voie, l: v.l });
      }
    }
  }
  return {
    dist,
    itineraire: (arrivee) => {
      const etapes: Etape[] = [];
      for (let n = arrivee; ; ) {
        const d = depuis.get(n);
        etapes.unshift({ p: el(g.noeuds, n), voie: d?.voie ?? 0 });
        if (d === undefined) return etapes;
        n = d.n;
      }
    },
  };
}

// ── Destinations ────────────────────────────────────────────────────────────────────────────

type Batiment = EntreeCirculation['batiments'][number];

/** Le point de l'arête le plus proche de `p`. */
function surArete(r: Reseau, arete: Arete, p: PointScene): Arret {
  const { d, q } = plusProche(p, [el(r.noeuds, arete.a), el(r.noeuds, arete.b)]);
  return { arete, p: q, d };
}

/**
 * Où un tracteur s'arrête pour ce bâtiment : sur un chemin, au plus près de sa façade (15 m au plus) ; dans une serre qu'un chemin
 * traverse, sous le toit, au plus près de son milieu.
 */
function desserte(r: Reseau, b: Batiment, aretes: readonly Arete[]): Arret | null {
  let dedans: Arret | null = null;
  let dehors: Arret | null = null;
  const emprise = rect(b.x, b.z, b.largeur, b.profondeur, b.angle);
  const aFacade = (p: PointScene): number => {
    const dx = Math.abs((p.x - b.x) * emprise.c - (p.z - b.z) * emprise.s) - emprise.hx;
    const dz = Math.abs((p.x - b.x) * emprise.s + (p.z - b.z) * emprise.c) - emprise.hz;
    return Math.hypot(Math.max(0, dx), Math.max(0, dz));
  };
  for (const arete of aretes) {
    const [a, c] = [el(r.noeuds, arete.a), el(r.noeuds, arete.b)];
    const milieu = surArete(r, arete, b);
    if (dans(milieu.p.x, milieu.p.z, emprise)) {
      if (dedans === null || milieu.d < dedans.d) dedans = milieu;
      continue;
    }
    // Trop loin pour desservir ce bâtiment : inutile de chercher la place exacte.
    if (milieu.d > Math.hypot(emprise.hx, emprise.hz) + DESSERTE_M) continue;
    const n = Math.max(1, Math.ceil(ecart(a, c)));
    for (let i = 0; i <= n; i += 1) {
      const p = { x: a.x + ((c.x - a.x) * i) / n, z: a.z + ((c.z - a.z) * i) / n };
      const d = aFacade(p);
      if (d <= DESSERTE_M && (dehors === null || d < dehors.d - 1e-6)) dehors = { arete, p, d };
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
function accesMagasin(r: Reseau, m: Batiment, aretes: readonly Arete[], obstacles: readonly Rect[]): (Arret & { readonly place: PointScene }) | null {
  let meilleur: (Arret & { readonly place: PointScene }) | null = null;
  for (const place of placesDuMagasin(m)) {
    for (const arete of aretes) {
      const k = surArete(r, arete, place);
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

/** Les véhicules et leurs trajets pour une ferme : pur, déterministe selon la graine. */
export function genererCirculation(entree: EntreeCirculation, graine: string): Circulation {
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
  const reseau = reseauDe(lignes, entree);
  const routes = routesDe(lignes);

  // Les destinations : les bâtiments desservis par un chemin raccordé, et l'accès au magasin depuis le réseau d'où viennent les voitures.
  const utiles = reseau.aretes.filter((a) => reseau.raccordees.has(reseau.composante(a.a)));
  const chemins = utiles.filter((a) => a.ligne.nature === 'chemin');
  const dessertes = entree.batiments.flatMap((b) => desserte(reseau, b, chemins) ?? []).slice(0, DESTINATIONS_MAX);
  // Les bouts d'où l'on vient : ceux de la route la plus longue qui mène quelque part ; sans route, les bouts des chemins.
  const nombreAretes = new Map<number, number>();
  for (const a of reseau.aretes) for (const n of [a.a, a.b]) nombreAretes.set(n, (nombreAretes.get(n) ?? 0) + 1);
  const noeudEn = (p: PointScene): number => reseau.noeuds.findIndex((q) => ecart(p, q) <= TOLERANCE_NOEUD_M);
  const entrees = routes.length > 0 ? routes.map((r) => [el(r.points, 0), el(r.points, r.points.length - 1)].map(noeudEn).filter((n) => n >= 0)) : [reseau.noeuds.flatMap((_, n) => (nombreAretes.get(n) === 1 ? [n] : []))];
  const magasin = entree.batiments.find((b) => b.type === 'magasin');
  const depuisEntree = new Set(entrees.flat().map((n) => reseau.composante(n)));
  const carrossables = (routes.length > 0 ? reseau.aretes : utiles).filter((a) => depuisEntree.has(reseau.composante(a.a)));
  const acces = magasin === undefined ? null : accesMagasin(reseau, magasin, carrossables, obstacles);
  const graphe = grapheAvec(reseau, acces === null ? dessertes : [...dessertes, acces]);

  // Tracteurs : le plus court trajet entre deux destinations, tirées sans remise tant qu'il en reste.
  const itineraires = dessertes.map((_, i) => plusCourts(graphe, el(graphe.numeros, i)));
  const paires = dessertes.flatMap((_, i) => dessertes.slice(i + 1).flatMap((_d, k) => {
    const j = i + 1 + k;
    const d = el(el(itineraires, i).dist, el(graphe.numeros, j));
    return Number.isFinite(d) && d >= TRAJET_MIN_M ? [[i, j] as const] : [];
  }));
  let restantes = [...paires];
  const departTracteurs = hasard();
  for (let k = 0; k < nTracteurs && paires.length > 0; k += 1) {
    if (restantes.length === 0) restantes = [...paires];
    const [paire] = restantes.splice(Math.floor(hasard() * restantes.length), 1);
    if (paire === undefined) break;
    const id = `chemin-${paire.join('-')}`;
    let t = trajets.find((x) => x.id === id);
    if (t === undefined) {
      t = allerRetour(id, 'chemin', el(itineraires, paire[0]).itineraire(el(graphe.numeros, paire[1])), obstacles, [5, 5]);
      trajets.push(t);
    }
    vehicules.push({ id: `tracteur-${String(k)}`, sorte: 'tracteur', trajet: id, vitesse: VITESSE_TRACTEUR, decalage: (departTracteurs + k / nTracteurs) * dureeCycle(t, VITESSE_TRACTEUR), versMagasin: false, teinte: teinte() });
  }

  // Voitures du magasin : du bord de la ferme à la place devant la façade, et retour. Deux au plus, à un demi-tour de cycle l'une de l'autre.
  if (acces !== null) {
    const { dist, itineraire } = plusCourts(graphe, el(graphe.numeros, dessertes.length));
    const atteints = entrees.map((bouts) => bouts.filter((n) => Number.isFinite(el(dist, n)))).find((bouts) => bouts.length > 0) ?? [];
    // Sans route, on vient du bout de chemin le plus éloigné ; par la route, d'un de ses deux bouts.
    const depart = routes.length > 0 ? atteints[Math.floor(hasard() * atteints.length)] : [...atteints].sort((a, b) => el(dist, b) - el(dist, a))[0];
    if (depart !== undefined) {
      const versLeBord = itineraire(depart);
      const etapes: Etape[] = versLeBord.map((x, i) => ({ p: x.p, voie: versLeBord[i + 1]?.voie ?? 0 })).reverse();
      const t = allerRetour('magasin', 'magasin', [...etapes, { p: acces.place, voie: 0 }], obstacles, [4, 8], true);
      trajets.push(t);
      const vitesse = VITESSE_VOITURE - 0.5;
      const cycle = dureeCycle(t, vitesse);
      const avance = hasard() * cycle;
      const n = nVoitures >= 4 ? 2 : 1;
      for (let k = 0; k < n; k += 1) vehicules.push({ id: `voiture-magasin-${String(k)}`, sorte: 'voiture', trajet: t.id, vitesse, decalage: avance + (k / n) * cycle, versMagasin: true, teinte: teinte() });
    }
  }

  // Voitures de passage : la plus longue route, dans les deux sens, chacune à sa droite, espacées régulièrement.
  const route = routes[0];
  if (route !== undefined) {
    const n = Math.max(2, nVoitures - vehicules.filter((v) => v.versMagasin).length);
    const voie = voieDe(route);
    const etapes = route.points.map((p) => ({ p, voie }));
    [etapes, [...etapes].reverse()].forEach((sens, s) => {
      const points = tracer(sens, obstacles, false);
      const aller = aDroite(points);
      // Quelque chose empiète sur cette voie : personne n'y passe.
      if (!aller.points.slice(1).every((b, i) => segmentLibre(el(aller.points, i), b, obstacles))) return;
      const t: Trajet = { id: `route-${String(s)}`, sorte: 'route', points, voie, aller, retour: null, pauses: [0, 0], depuisLeBord: true };
      trajets.push(t);
      const surCetteVoie = s === 0 ? Math.ceil(n / 2) : Math.floor(n / 2);
      const avance = hasard();
      for (let k = 0; k < surCetteVoie; k += 1) {
        vehicules.push({ id: `voiture-${String(s)}-${String(k)}`, sorte: 'voiture', trajet: t.id, vitesse: VITESSE_VOITURE, decalage: (avance + (k + 0.3 * hasard()) / surCetteVoie) * dureeCycle(t, VITESSE_VOITURE), versMagasin: false, teinte: teinte() });
      }
    });
  }
  return { trajets, vehicules, route: null };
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
