/**
 * Vue 3D (T32b, T32f) — hauteur rendue des dalles des planches, avec ou sans plants. Dans son propre
 * module (T71) : les planches (Vue3d.tsx) s'en servent dès le premier affichage, alors que le
 * rendu des plants (./plants-rendu.ts, qui les réexporte) se charge à la demande, avec la couche
 * des plants (./couche-plants.ts). Ni three ni React ici.
 */
import type { PlantsPlanche } from './plants.ts';

/** Hauteur de la planche vue de loin : la dalle, plus la gouttière, plus le feuillage ou la structure. */
export function hauteurDeMasse(base: number, p: PlantsPlanche | null): number {
  return p === null ? base : base + p.surelevationM + Math.max(p.echelleVerticale, p.structureM);
}

/**
 * Épaisseur de la dalle d'une planche qui porte des plants, vue de près (m de scène) : les jeunes plants
 * ne s'enfouissent plus. 1/32 m (3,1 cm), exactement représentable en flottant 32 bits : la pose des instances ne l'arrondit pas.
 */
export const EPAISSEUR_DALLE_PLANTS_M = 0.03125;

/** Hauteur rendue de la dalle EN DÉTAIL : fine quand elle porte des plants, inchangée sinon. */
export function hauteurDalle(base: number, p: PlantsPlanche | null): number {
  return p === null ? base : Math.min(base, EPAISSEUR_DALLE_PLANTS_M);
}

/** T122a : sans le calque « Familles », une planche est une butte de terre de cette hauteur au plus, cultivée ou non : ce sont les plants qui montent. */
export const HAUTEUR_BUTTE_M = 0.13;
/** T146 : le rail d'une gouttière hors-sol, sous les sacs, et le dessus des sacs au-dessus de la hauteur de travail. */
const BAC_M = 0.06;
const BAC_SOUS_M = 0.1;
const SACS_DESSUS_M = 0.05;

/** La butte (ou le bac) d'une planche vue au naturel : le bas et l'épaisseur du volume. */
export function butteNaturelle(base: number, surelevationM: number): { readonly y0: number; readonly h: number } {
  return surelevationM > 0 ? { y0: surelevationM - BAC_SOUS_M, h: BAC_M } : { y0: 0, h: Math.min(base, HAUTEUR_BUTTE_M) };
}

/** Hauteur du sol sous un rang à `dz` du milieu d'une planche de largeur `largeur` : le dessus de la butte (./formes-jeu.ts), qui s'arrondit au bord. */
export function solDuRang(base: number, surelevationM: number, dz: number, largeur: number): number {
  if (surelevationM > 0) return surelevationM + SACS_DESSUS_M;
  const { y0, h } = butteNaturelle(base, surelevationM);
  return y0 + h * (1 - 0.35 * Math.min(1, Math.max(0, (Math.abs(dz) / Math.max(largeur, 1e-6) - 0.3) / 0.2)));
}
