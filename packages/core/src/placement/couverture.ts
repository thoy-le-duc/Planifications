/**
 * T128 : la couverture d'un bâtiment (`batiment.couverture`), facultative : nulle ou absente, l'aspect d'avant. Une serre est sous
 * bâche, en verre, ou en verre avec des panneaux solaires sur un pan ; un autre bâtiment a un toit de tuiles, de tôle ou de panneaux.
 * La même règle au téléphone, au serveur, dans le plan préparé et (en CHECK) dans la base.
 */
import type { TypeBatiment } from '../domaine/entites.ts';

export const COUVERTURES_SERRE = ['bache', 'verre', 'verre_solaire'] as const;
export const COUVERTURES_BATIMENT = ['tuile', 'tole_rouge', 'tole_grise', 'solaire'] as const;
export type CouvertureSerre = (typeof COUVERTURES_SERRE)[number];
export type CouvertureBatiment = (typeof COUVERTURES_BATIMENT)[number];
export type Couverture = CouvertureSerre | CouvertureBatiment;

/** Les couvertures que ce type de bâtiment peut avoir. */
export function couverturesDe(type: TypeBatiment): readonly Couverture[] {
  return type === 'serre_tunnel' || type === 'serre_chapelle' ? COUVERTURES_SERRE : COUVERTURES_BATIMENT;
}

/** La couverture lue d'une ligne ou d'un fichier ; null si elle est absente, inconnue, ou si elle ne va pas avec le type. */
export function lireCouverture(type: TypeBatiment, v: unknown): Couverture | null {
  return couverturesDe(type).find((c) => c === v) ?? null;
}

export function couvertureAcceptee(type: TypeBatiment, v: unknown): boolean {
  return v === null || v === undefined || lireCouverture(type, v) !== null;
}
