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
}

export interface GrilleBatiment {
  readonly longueurM: number;
  readonly largeurM: number;
  readonly nbChapelles?: number | null;
  readonly nbTroncons?: number | null;
  readonly largeurAlleeM?: number | null;
}

const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;

/** Une nef, rien d'autre : serre sans grille, tunnel, volume. */
export const structureSansGrille: StructureSerre = { nefs: 1, lignesPoteaux: [], rangeesPoteaux: [], gouttieres: [], serreModule: false };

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
  for (let t = 0; t < nbTroncons; t += 1) {
    const debut = -b.longueurM / 2 + t * (dim.longueurTronconM + allee);
    const fin = debut + dim.longueurTronconM;
    if (nefs > 1 || nbTroncons > 1) {
      // Une rangée par travée (la largeur d'allée) depuis le début du tronçon, puis une à sa fin.
      if (allee > 0) for (let k = 0; debut + k * allee < fin - 1e-6; k += 1) rangees.push(mm(debut + k * allee));
      else rangees.push(mm(debut));
      rangees.push(mm(fin));
    }
  }
  return { nefs, lignesPoteaux, rangeesPoteaux: rangees, gouttieres, serreModule: nefs > 1 };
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
}

interface SerreDessinee {
  readonly x: number;
  readonly z: number;
  readonly angle: number;
  readonly hauteur: number;
  readonly profondeur: number;
  readonly lignesPoteaux?: readonly number[];
  readonly rangeesPoteaux?: readonly number[];
  readonly gouttieres?: readonly number[];
}

/** Hauteur des poteaux (m) : au plus 2,5 m, la moitié de la serre sinon ; la gouttière court à leur sommet. */
const hauteurPoteau = (hauteurSerre: number): number => Math.min(2.5, hauteurSerre / 2);
const SECTION_POTEAU_M = 0.15;
const LARGEUR_GOUTTIERE_M = 0.3;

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
    for (const lx of b.lignesPoteaux ?? []) {
      for (const lz of b.rangeesPoteaux ?? []) {
        const p = aScene(lx, lz);
        pieces.push({ x: p.x, y: h / 2, z: p.z, angle: b.angle, ex: SECTION_POTEAU_M, ey: h, ez: SECTION_POTEAU_M });
      }
    }
    for (const lx of b.gouttieres ?? []) {
      const p = aScene(lx, 0);
      pieces.push({ x: p.x, y: h, z: p.z, angle: b.angle, ex: LARGEUR_GOUTTIERE_M, ey: SECTION_POTEAU_M, ez: b.profondeur });
    }
  }
  return pieces;
}
