/**
 * T113 (règle 4) — les étiquettes de la vue 3D ne se superposent jamais : quand deux se chevauchent à l'écran, la
 * plus lointaine se cache. Pur : des rectangles en pixels en entrée, l'ensemble des identifiants à cacher en sortie.
 * Contrat : ./etiquettes-chevauchement.test.ts.
 */
export interface EtiquetteEcran {
  readonly id: string;
  /** Centre, en pixels d'écran. */
  readonly x: number;
  readonly y: number;
  readonly largeur: number;
  readonly hauteur: number;
  /** Distance à la caméra : plus c'est petit, plus c'est proche. */
  readonly profondeur: number;
}

function secoupent(a: EtiquetteEcran, b: EtiquetteEcran): boolean {
  return Math.abs(a.x - b.x) < (a.largeur + b.largeur) / 2 && Math.abs(a.y - b.y) < (a.hauteur + b.hauteur) / 2;
}

/** Du plus proche au plus lointain : gardée si elle ne recouvre aucune gardée, sinon cachée (une cachée n'en cache aucune). */
export function etiquettesACacher(etiquettes: readonly EtiquetteEcran[]): Set<string> {
  const ordre = etiquettes.map((e, rang) => ({ e, rang })).sort((a, b) => a.e.profondeur - b.e.profondeur || a.rang - b.rang);
  const gardees: EtiquetteEcran[] = [];
  const cachees = new Set<string>();
  for (const { e } of ordre) {
    if (gardees.some((g) => secoupent(g, e))) cachees.add(e.id);
    else gardees.push(e);
  }
  return cachees;
}
