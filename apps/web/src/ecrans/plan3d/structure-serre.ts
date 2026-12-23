/**
 * T108 — la structure d'une serre d'après sa grille (T88) : lignes de poteaux entre les chapelles, rangées de poteaux sur la
 * longueur à chaque travée, gouttières. Pur : ni React, ni three. Repère de la serre : x = largeur, z = longueur, origine au
 * centre (comme `arceaux`).
 *
 * Une serre qui a une grille (nb_chapelles) est dessinée avec exactement ses chapelles ; sans grille, une seule nef : le
 * nombre n'est jamais déduit de la largeur. La travée sur la longueur est la largeur d'allée : chaque tronçon a une rangée à son
 * début, une tous les `allée` mètres, et une à sa fin ; une allée est donc bordée de deux rangées, jamais traversée par une.
 */
import { dimensionsGrille } from '@planif/core/placement';

/** Vert de la structure des serres de Théophane (poteaux et gouttières de la serre-module) : une teinte de la scène, pas un jeton. */
export const TEINTE_STRUCTURE_MODULE = 0x2e7d32;

export interface StructureSerre {
  readonly nefs: number;
  /** x locaux des lignes de poteaux intérieures, entre deux chapelles. */
  readonly lignesPoteaux: readonly number[];
  /** z locaux des rangées de poteaux sur la longueur. */
  readonly rangeesPoteaux: readonly number[];
  /** x locaux des gouttières : une de chaque côté de chaque chapelle (soit nefs + 1 lignes). */
  readonly gouttieres: readonly number[];
  /** Serre en grille de plusieurs chapelles : une seule structure continue, verte. */
  readonly serreModule: boolean;
  /** z locaux du centre de chaque allée entre deux tronçons ; vide sans allée. */
  readonly allees: readonly number[];
  /** Largeur des allées (m) ; 0 sans allée. */
  readonly largeurAllee: number;
}

/**
 * T127 : la structure d'une grande serre en grille détaillée, calculée avec le plan (plan/structure-detaillee.ts) : la vue 3D la
 * dessine sans en charger le calcul.
 */
export interface StructureDetaillee extends StructureSerre {
  /** Le toit, chapelle par chapelle. */
  readonly pans: readonly PanDeSerre[];
  /** Les pans voisins de même étendue réunis : l'emprise en peu de rectangles (`nef` : la première). */
  readonly parties: readonly PanDeSerre[];
  /** La largeur de chaque allée, dans l'ordre de `allees`. */
  readonly largeursAllees: readonly number[];
  /** Le tour de l'emprise, en repère de scène (x, z = −y). */
  readonly contour: readonly { readonly x: number; readonly z: number }[];
}

/** T127 : une bâche et ses deux pignons : une chapelle (`nef`, de 1) d'un tenant, allées comprises ; mètres, repère de la serre. */
export interface PanDeSerre {
  readonly nef: number;
  readonly x: number;
  readonly z: number;
  readonly largeur: number;
  readonly profondeur: number;
}

interface RectangleEnPans {
  readonly largeur: number;
  readonly profondeur: number;
  readonly pans?: readonly PanDeSerre[];
  readonly parties?: readonly PanDeSerre[];
}

/** Les pans d'une serre : ceux de sa grille détaillée, sinon un par chapelle, d'un bout à l'autre. */
export function pansDe(b: RectangleEnPans & { readonly nefs: number }): readonly PanDeSerre[] {
  const largeur = b.largeur / b.nefs;
  return b.pans ?? Array.from({ length: b.nefs }, (_, j) => ({ nef: j + 1, x: -b.largeur / 2 + (j + 0.5) * largeur, z: 0, largeur, profondeur: b.profondeur }));
}

/** L'emprise réelle d'un bâtiment, en rectangles de scène : lui-même, ou (T127) ses pans voisins de même étendue réunis. */
export function partiesDe<B extends RectangleEnPans & { readonly x: number; readonly z: number; readonly angle: number }>(b: B): readonly B[] {
  if (b.parties === undefined) return [b];
  const cos = Math.cos(b.angle);
  const sin = Math.sin(b.angle);
  return b.parties.map((p) => ({ ...b, x: b.x + p.x * cos + p.z * sin, z: b.z - p.x * sin + p.z * cos, largeur: p.largeur, profondeur: p.profondeur }));
}

export interface GrilleBatiment {
  readonly longueurM: number;
  readonly largeurM: number;
  readonly nbChapelles?: number | null;
  readonly nbTroncons?: number | null;
  readonly largeurAlleeM?: number | null;
}

/** Garde-fou : travées par tronçon, au plus. */
const TRAVEES_MAX = 60;

const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;

/** Une nef, rien d'autre : serre sans grille, tunnel, volume. */
export const structureSansGrille: StructureSerre = { nefs: 1, lignesPoteaux: [], rangeesPoteaux: [], gouttieres: [], serreModule: false, allees: [], largeurAllee: 0 };

/** La structure d'une serre chapelle ; sans grille exploitable : une nef et rien d'autre. */
export function structureDeSerre(b: GrilleBatiment): StructureSerre {
  const nbChapelles = b.nbChapelles ?? null;
  if (nbChapelles === null) return structureSansGrille;
  const dim = dimensionsGrille(b);
  if (dim === null) return structureSansGrille;
  const nefs = nbChapelles;
  const lignesPoteaux = Array.from({ length: nefs - 1 }, (_, i) => mm(-b.largeurM / 2 + (i + 1) * dim.largeurChapelleM));
  const gouttieres = nefs === 1 ? [] : [-b.largeurM / 2, ...lignesPoteaux, b.largeurM / 2];
  const nbTroncons = b.nbTroncons ?? 1;
  const allee = nbTroncons === 1 ? 0 : (b.largeurAlleeM ?? 0);
  const rangees: number[] = [];
  const allees: number[] = [];
  for (let t = 0; t < nbTroncons; t += 1) {
    const debut = -b.longueurM / 2 + t * (dim.longueurTronconM + allee);
    if (t > 0) allees.push(mm(debut - allee / 2));
    if (nefs > 1 || nbTroncons > 1) {
      // Travées égales sur le tronçon, d'environ la largeur d'allée : jamais deux rangées collées (garde-fou : au plus 60 travées).
      const n = allee > 0 ? Math.min(TRAVEES_MAX, Math.max(1, Math.round(dim.longueurTronconM / allee))) : 1;
      for (let k = 0; k <= n; k += 1) rangees.push(mm(debut + (k * dim.longueurTronconM) / n));
    }
  }
  return { nefs, lignesPoteaux, rangeesPoteaux: rangees, gouttieres, serreModule: nefs > 1, allees, largeurAllee: allee };
}

/** Une pièce de la structure, en repère de scène : boîte unité posée par `poser` (centre en y, échelle, angle de la serre). */
export interface PieceStructure {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly ex: number;
  readonly ey: number;
  readonly ez: number;
  /** Couleur de la pièce, 0xRRGGBB. */
  readonly teinte: number;
}

interface SerreDessinee {
  readonly nefs?: number;
  readonly x: number;
  readonly z: number;
  readonly angle: number;
  readonly hauteur: number;
  readonly profondeur: number;
  readonly lignesPoteaux?: readonly number[];
  readonly rangeesPoteaux?: readonly number[];
  readonly gouttieres?: readonly number[];
  readonly largeur: number;
  readonly allees?: readonly number[];
  readonly largeurAllee?: number;
  readonly pans?: readonly PanDeSerre[];
  readonly largeursAllees?: readonly number[];
}

/** Hauteur des poteaux (m) : au plus 2,5 m, la moitié de la serre sinon ; la gouttière court à leur sommet. */
const hauteurPoteau = (hauteurSerre: number): number => Math.min(2.5, hauteurSerre / 2);
const SECTION_POTEAU_M = 0.4;
const LARGEUR_GOUTTIERE_M = 0.6;
const EPAISSEUR_GOUTTIERE_M = 0.25;
const EPAISSEUR_SOL_ALLEE_M = 0.03;
/** Sol d'une allée entre deux tronçons : un sable clair, distinct du vert de la structure et du sol. */
export const TEINTE_SOL_ALLEE = 0xd8c690;

/**
 * Poteaux (à chaque croisement d'une ligne entre chapelles et d'une rangée de travée) et gouttières (une par ligne de chapelle,
 * sur toute la longueur) des serres en grille, tous en boîtes unités : un seul InstancedMesh les dessine.
 */
export function piecesDeStructure(serres: readonly SerreDessinee[]): PieceStructure[] {
  const pieces: PieceStructure[] = [];
  for (const b of serres) {
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    const h = hauteurPoteau(b.hauteur);
    const aScene = (lx: number, lz: number): { readonly x: number; readonly z: number } => ({ x: b.x + lx * cos + lz * sin, z: b.z - lx * sin + lz * cos });
    // Poteaux : sur chaque ligne entre chapelles et sur les deux parois extérieures (côtés longs).
    const lignes = (b.rangeesPoteaux ?? []).length > 0 ? [-b.largeur / 2, ...(b.lignesPoteaux ?? []), b.largeur / 2] : [];
    // T127 : rien dans la découpe d'une grande serre ; la structure suit les pans (bords compris).
    const tient = (p: PanDeSerre, lx: number, lz: number): boolean => Math.abs(lx - p.x) <= p.largeur / 2 + 0.001 && Math.abs(lz - p.z) <= p.profondeur / 2 + 0.001;
    for (const lx of lignes) {
      for (const lz of b.rangeesPoteaux ?? []) {
        if (b.pans?.some((p) => tient(p, lx, lz)) === false) continue;
        const p = aScene(lx, lz);
        pieces.push({ x: p.x, y: h / 2, z: p.z, angle: b.angle, ex: SECTION_POTEAU_M, ey: h, ez: SECTION_POTEAU_M, teinte: TEINTE_STRUCTURE_MODULE });
      }
    }
    // Une gouttière par ligne, sur la longueur du pan qu'elle borde (deux pans de même étendue ont la même).
    const gouttieres = b.pans === undefined ? (b.gouttieres ?? []).map((lx) => [lx, 0, b.profondeur] as const) : b.nefs === 1 ? [] : b.pans.flatMap((p) => [-1, 1].flatMap((s) => (s > 0 && b.pans?.some((q) => q.nef === p.nef + 1 && q.z === p.z && q.profondeur === p.profondeur) === true ? [] : [[p.x + (s * p.largeur) / 2, p.z, p.profondeur] as const])));
    for (const [lx, lz, ez] of gouttieres) {
      const p = aScene(lx, lz);
      pieces.push({ x: p.x, y: h, z: p.z, angle: b.angle, ex: LARGEUR_GOUTTIERE_M, ey: EPAISSEUR_GOUTTIERE_M, ez, teinte: TEINTE_STRUCTURE_MODULE });
    }
    (b.allees ?? []).forEach((lz, i) => {
      // T127 : le sol d'une allée intérieure, sous les seuls pans qui la couvrent.
      const dessous = b.pans === undefined ? [{ x: 0, largeur: b.largeur }] : b.pans.filter((p) => tient(p, p.x, lz));
      for (const d of dessous) {
        const p = aScene(d.x, lz);
        pieces.push({ x: p.x, y: EPAISSEUR_SOL_ALLEE_M / 2, z: p.z, angle: b.angle, ex: d.largeur, ey: EPAISSEUR_SOL_ALLEE_M, ez: b.largeursAllees?.[i] ?? b.largeurAllee ?? 0, teinte: TEINTE_SOL_ALLEE });
      }
    });
  }
  return pieces;
}
