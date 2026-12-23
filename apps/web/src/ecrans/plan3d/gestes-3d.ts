/**
 * T117 (règles 3 et 6) — calculs purs des gestes de la caméra : le pincement (deux doigts) et la distance au-delà de
 * laquelle les noms disparaissent. Contrat : ./gestes-3d.test.ts.
 */
/**
 * T119 : de combien un appui peut bouger et rester un tap (px CSS). Un doigt, avec des gants, tremble plus qu'une souris.
 * `reel` faux : geste relayé depuis un nom (T117), qui est déjà un glissé.
 */
export const seuilDeGlisse = (type: string, reel: boolean): number => (reel && type === 'touch' ? 10 : 4);

export interface BornesDistance {
  readonly min: number;
  readonly max: number;
}

/** Les doigts s'écartent : la caméra s'approche dans le même rapport ; ils se rapprochent : elle s'éloigne. */
export function distanceApresPincement(distanceDebut: number, ecartDebut: number, ecartActuel: number, bornes: BornesDistance): number {
  if (!(ecartDebut > 0) || !(ecartActuel > 0) || !Number.isFinite(ecartDebut + ecartActuel)) return distanceDebut;
  return Math.min(bornes.max, Math.max(bornes.min, (distanceDebut * ecartDebut) / ecartActuel));
}

/** Les noms ne se lisent plus quand la caméra est plus loin que 1,5 fois la vue d'ouverture (toute la ferme cadrée). */
export const FACTEUR_NOMS_LOIN = 1.5;

export function nomsLisibles(distance: number, distanceOuverture: number): boolean {
  return distance <= distanceOuverture * FACTEUR_NOMS_LOIN;
}
