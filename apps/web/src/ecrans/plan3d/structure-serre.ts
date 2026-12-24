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
import { METAL_CLAIR } from './palette-3d.ts';
import type { RectangleDeScene } from './parties-serre.ts';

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
  /** Les pans voisins de même étendue réunis, en repère de scène : l'emprise en peu de rectangles. */
  readonly parties: readonly RectangleDeScene[];
  /** La largeur de chaque allée, dans l'ordre de `allees`. */
  readonly largeursAllees: readonly number[];
  /** Poteaux, gouttières et sols d'allée, là où un pan les couvre : rien dans la découpe. */
  readonly pieces: PiecesDetaillees;
  /** Le tour de l'emprise dans le repère du bâtiment (x, y), et en repère de scène (x, z = −y). */
  readonly tour: readonly { readonly x: number; readonly y: number }[];
  readonly contour: readonly { readonly x: number; readonly z: number }[];
}

/** T127 : centres locaux (x, z) des poteaux ; gouttières [x, z, longueur] ; sols d'allée [x, z, largeur, profondeur]. */
export interface PiecesDetaillees {
  readonly poteaux: readonly (readonly [number, number])[];
  readonly gouttieres: readonly (readonly [number, number, number])[];
  readonly sols: readonly (readonly [number, number, number, number])[];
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
}

/** Les pans d'une serre : ceux de sa grille détaillée, sinon un par chapelle, d'un bout à l'autre. */
export function pansDe(b: RectangleEnPans & { readonly nefs: number }): readonly PanDeSerre[] {
  const largeur = b.largeur / b.nefs;
  return b.pans ?? Array.from({ length: b.nefs }, (_, j) => ({ nef: j + 1, x: -b.largeur / 2 + (j + 0.5) * largeur, z: 0, largeur, profondeur: b.profondeur }));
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
  readonly id?: string;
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
  readonly pieces?: PiecesDetaillees;
  readonly couverture?: string;
  readonly nefs?: number;
}

/**
 * T128 : hauteur de gouttière (m) d'une serre en verre, une dent de scie douce au-dessus ; null pour tout autre bâtiment. Les poteaux et
 * les gouttières montent jusque-là.
 */
export function gouttiereVitree(b: { readonly couverture?: string | undefined; readonly hauteur: number; readonly largeur: number; readonly nefs?: number }): number | null {
  if (!estEnVerre(b)) return null;
  return b.hauteur - Math.min(b.hauteur * 0.6, Math.min(3, Math.max(0.5, (0.2 * b.largeur) / (b.nefs ?? 1))));
}
/** T128 : une serre en verre, avec ou sans panneaux : ni arceaux, ni bâche, ni lisses ; ./toiture.ts la couvre. */
export const estEnVerre = (b: { readonly couverture?: string | undefined }): boolean => b.couverture?.startsWith('verre') ?? false;

/** Hauteur des poteaux (m) : au plus 2,5 m, la moitié de la serre sinon ; la gouttière court à leur sommet. */
const hauteurPoteau = (hauteurSerre: number): number => Math.min(2.5, hauteurSerre / 2);
const SECTION_POTEAU_M = 0.4;
const LARGEUR_GOUTTIERE_M = 0.6;
const EPAISSEUR_GOUTTIERE_M = 0.25;
const EPAISSEUR_SOL_ALLEE_M = 0.03;
const SECTION_PRES_M = 0.08;
const LARGEUR_GOUTTIERE_PRES_M = 0.12;
/** Sol d'une allée entre deux tronçons : un sable clair, distinct du vert de la structure et du sol. */
export const TEINTE_SOL_ALLEE = 0xd8c690;

/**
 * Poteaux (à chaque croisement d'une ligne entre chapelles et d'une rangée de travée) et gouttières (une par ligne de chapelle,
 * sur toute la longueur ; T130 : fins dans la serre `presDe`) des serres en grille, tous en boîtes unités : un seul InstancedMesh les dessine.
 */
export function piecesDeStructure(serres: readonly SerreDessinee[], presDe: string | null = null): PieceStructure[] {
  const pieces: PieceStructure[] = [];
  for (const b of serres) {
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    const verre = gouttiereVitree(b);
    const h = verre ?? hauteurPoteau(b.hauteur);
    // Poteaux : sur chaque ligne entre chapelles et sur les deux parois extérieures (côtés longs).
    const { poteaux, gouttieres, sols }: PiecesDetaillees = b.pieces ?? {
      poteaux: [-b.largeur / 2, ...(b.lignesPoteaux ?? []), b.largeur / 2].flatMap((lx) => (b.rangeesPoteaux ?? []).map((lz) => [lx, lz] as const)),
      gouttieres: (b.gouttieres ?? []).map((lx) => [lx, 0, b.profondeur]),
      sols: (b.allees ?? []).map((lz) => [0, lz, b.largeur, b.largeurAllee ?? 0]),
    };
    const poser = (lx: number, lz: number, y: number, ex: number, ey: number, ez: number, teinte: number): void => {
      pieces.push({ x: b.x + lx * cos + lz * sin, z: b.z - lx * sin + lz * cos, y, angle: b.angle, ex, ey, ez, teinte });
    };
    // T128 : sous le verre, des poteaux fins ; ceux des parois et les chéneaux entre les chapelles sont clairs.
    // T130 : dans la serre où l'on est (ou que l'on approche), les tubes ont leur vraie section ; de loin, un trait lisible.
    const pres = presDe !== null && b.id === presDe;
    const section = pres ? SECTION_PRES_M : verre === null ? SECTION_POTEAU_M : 0.25;
    const largeurGouttiere = pres ? LARGEUR_GOUTTIERE_PRES_M : verre === null ? LARGEUR_GOUTTIERE_M : 0.25;
    for (const [lx, lz] of poteaux) {
      const bord = verre !== null && (Math.abs(lx) > b.largeur / 2 - 0.1 || Math.abs(lz) > b.profondeur / 2 - 0.1);
      poser(lx, lz, h / 2, section, h, section, bord ? METAL_CLAIR : TEINTE_STRUCTURE_MODULE);
    }
    for (const [lx, lz, ez] of gouttieres) poser(lx, lz, h, largeurGouttiere, pres ? LARGEUR_GOUTTIERE_PRES_M : EPAISSEUR_GOUTTIERE_M, ez, verre === null ? TEINTE_STRUCTURE_MODULE : METAL_CLAIR);
    for (const [lx, lz, ex, ez] of sols) poser(lx, lz, EPAISSEUR_SOL_ALLEE_M / 2, ex, EPAISSEUR_SOL_ALLEE_M, ez, TEINTE_SOL_ALLEE);
  }
  return pieces;
}
