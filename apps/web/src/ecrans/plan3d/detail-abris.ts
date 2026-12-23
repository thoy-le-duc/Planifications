/**
 * T102 — jumeau 3D : le détail qui rend une serre reconnaissable. Une faîtière et deux lisses par chapelle (les longerons
 * que l'on voit à travers la bâche), une porte à chaque pignon de chaque chapelle, les chapelles elles-mêmes (une par
 * nef et par tronçon de la grille de T88). Tout reste dans l'emprise du plan, au centimètre (règle de T91) : un détail
 * décoratif ne change jamais la largeur ni la longueur d'une serre. Pur : ni React ni three ; repère de la serre
 * (x = largeur, z = longueur, origine au centre), comme `arceaux` et `piecesDeStructure`.
 */
import { COULEUR_BOIS_3D } from '../../ui/jetons.ts';
import { METAL_CLAIR } from './palette-3d.ts';
import { pansDe, type PieceStructure } from './structure-serre.ts';
import type { BatimentScene } from './scene.ts';

/** Une chapelle : sa largeur et le segment de la longueur qu'elle couvre (un tronçon de la serre). */
export interface Chapelle {
  /** x local du milieu. */
  readonly x: number;
  readonly largeur: number;
  readonly z0: number;
  readonly z1: number;
}

export type SortePiece = 'faitiere' | 'lisse' | 'porte';

/** Une pièce de détail, boîte centrée en (x, y, z) de dimensions (ex, ey, ez), en repère de la serre. */
export interface PieceDetail {
  readonly sorte: SortePiece;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ex: number;
  readonly ey: number;
  readonly ez: number;
  readonly teinte: number;
}

export interface DetailAbri {
  /** Arceaux d'une chapelle sur toute la longueur (tous les 2 m, le dernier au pignon) ; 0 pour un volume. */
  readonly arceaux: number;
  readonly chapelles: readonly Chapelle[];
  readonly pieces: readonly PieceDetail[];
  /** Portes de pignon. */
  readonly portes: number;
  /** Largeur et longueur couvertes par le détail (les chapelles) : celles du plan. */
  readonly emprise: { readonly largeur: number; readonly profondeur: number };
}

/** Section des longerons (m) et épaisseur d'une porte de pignon, posée à l'intérieur du bout. */
const SECTION_LONGERON_M = 0.08;
const EPAISSEUR_PORTE_M = 0.08;
const LARGEUR_PORTE_MAX_M = 1.4;
const HAUTEUR_PORTE_MAX_M = 2;
/** Une lisse suit l'arceau à 45° de part et d'autre du faîtage. */
const COS_LISSE = Math.SQRT1_2;
const TEINTE_PORTE = Number.parseInt(COULEUR_BOIS_3D.slice(1), 16);

/** Les tronçons de la longueur (z0, z1), séparés par les allées ; un seul sans allée. */
function troncons(b: BatimentScene): readonly (readonly [number, number])[] {
  const la = b.largeurAllee ?? 0;
  const bornes: [number, number][] = [];
  let debut = -b.profondeur / 2;
  for (const a of b.allees ?? []) {
    bornes.push([debut, a - la / 2]);
    debut = a + la / 2;
  }
  bornes.push([debut, b.profondeur / 2]);
  return bornes;
}

const SANS_DETAIL: DetailAbri = { arceaux: 0, chapelles: [], pieces: [], portes: 0, emprise: { largeur: 0, profondeur: 0 } };

export function detailAbri(b: BatimentScene): DetailAbri {
  if (b.forme === 'volume') return SANS_DETAIL;
  const largeurNef = b.largeur / b.nefs;
  const chapelles: Chapelle[] = [];
  const pieces: PieceDetail[] = [];
  const pans = pansDe(b);
  // T127 : le toit d'une grille détaillée passe d'un tenant au-dessus de l'allée ; une grille simple garde ses longerons par tronçon.
  const bornes = b.pans === undefined ? troncons(b) : [null];
  for (const borne of bornes) {
    for (const { x, z: zPan, profondeur } of pans) {
      const [z0, z1] = borne ?? [zPan - profondeur / 2, zPan + profondeur / 2];
      chapelles.push({ x, largeur: largeurNef, z0, z1 });
      const longueur = Math.max(0.1, z1 - z0 - 0.1);
      const z = (z0 + z1) / 2;
      pieces.push({ sorte: 'faitiere', x, y: b.hauteur - SECTION_LONGERON_M / 2, z, ex: SECTION_LONGERON_M, ey: SECTION_LONGERON_M, ez: longueur, teinte: METAL_CLAIR });
      for (const sens of [-1, 1]) {
        pieces.push({ sorte: 'lisse', x: x + sens * (largeurNef / 2) * COS_LISSE, y: b.hauteur * COS_LISSE, z, ex: SECTION_LONGERON_M * 0.75, ey: SECTION_LONGERON_M * 0.75, ez: longueur, teinte: METAL_CLAIR });
      }
    }
  }
  // Une porte par chapelle à chaque bout de la serre : le début du premier tronçon, la fin du dernier.
  const largeurPorte = Math.min(LARGEUR_PORTE_MAX_M, largeurNef * 0.35);
  const hauteurPorte = Math.min(HAUTEUR_PORTE_MAX_M, b.hauteur * 0.8);
  let portes = 0;
  for (const sens of [-1, 1]) {
    for (const p of pans) {
      pieces.push({ sorte: 'porte', x: p.x, y: hauteurPorte / 2, z: p.z + sens * (p.profondeur / 2 - EPAISSEUR_PORTE_M / 2), ex: largeurPorte, ey: hauteurPorte, ez: EPAISSEUR_PORTE_M, teinte: TEINTE_PORTE });
      portes += 1;
    }
  }
  const x0 = Math.min(...chapelles.map((c) => c.x - c.largeur / 2));
  const x1 = Math.max(...chapelles.map((c) => c.x + c.largeur / 2));
  const z0 = Math.min(...chapelles.map((c) => c.z0));
  const z1 = Math.max(...chapelles.map((c) => c.z1));
  return { arceaux: b.arceaux.length, chapelles, pieces, portes, emprise: { largeur: x1 - x0, profondeur: z1 - z0 } };
}

/** Les pièces de détail de toutes les serres, en repère de scène, prêtes pour le maillage de structure (boîtes unités). */
export function piecesDetail(serres: readonly BatimentScene[]): PieceStructure[] {
  const resultat: PieceStructure[] = [];
  for (const b of serres) {
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    for (const p of detailAbri(b).pieces) {
      resultat.push({ x: b.x + p.x * cos + p.z * sin, y: p.y, z: b.z - p.x * sin + p.z * cos, angle: b.angle, ex: p.ex, ey: p.ey, ez: p.ez, teinte: p.teinte });
    }
  }
  return resultat;
}

/** Distance (m) sous laquelle la bâche commence à s'éclaircir, et au-delà de laquelle elle garde son opacité pleine. */
const PROCHE_M = 8;
const LOIN_M = 40;
/** Part de son opacité que la bâche garde quand la caméra est tout contre. */
const PART_PROCHE = 0.45;

/** Opacité de la bâche vue d'une distance `distanceM` : plus transparente de près, pour ne pas masquer ce qu'on regarde. */
export function opaciteBache(base: number, distanceM: number): number {
  const t = Math.min(1, Math.max(0, (distanceM - PROCHE_M) / (LOIN_M - PROCHE_M)));
  return base * (PART_PROCHE + (1 - PART_PROCHE) * t);
}
