/**
 * T127 : l'emprise réelle d'un bâtiment en rectangles de scène, pour tout ce qui le touche, l'éclaire ou le contourne (pointage, états
 * saisis, véhicules, lampadaires). Sans import de valeur : partagé entre le morceau de la vue 3D et ceux qu'elle charge à la demande.
 */
/** Un rectangle de scène, à l'angle de son bâtiment. */
export interface RectangleDeScene {
  readonly x: number;
  readonly z: number;
  readonly largeur: number;
  readonly profondeur: number;
}

interface RectangleEnParties extends RectangleDeScene {
  readonly parties?: readonly RectangleDeScene[];
}

/** L'emprise réelle d'un bâtiment, en rectangles de scène : lui-même, ou (T127) ses pans voisins de même étendue réunis. */
export function partiesDe<B extends RectangleEnParties>(b: B): readonly B[] {
  return b.parties?.map((p) => ({ ...b, ...p })) ?? [b];
}
