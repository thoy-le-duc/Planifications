/**
 * T102 — le balancement des plants en « Belle » ne vit que pendant un geste ou une animation de caméra, et 2 s après : puis la vue
 * retombe au repos (rendu à la demande, aucune image redemandée). Il s'arrête aussitôt que la page est cachée. Ses images ne
 * comptent pas pour la mesure de la qualité (elles ne disent rien de la fluidité de l'appareil). Pur : ni React ni three.
 */

/** Durée (ms) pendant laquelle le balancement continue après la dernière image qui n'était pas la sienne. */
export const DUREE_BALANCEMENT_MS = 2000;
/** Écart (ms) entre deux images de balancement. */
export const PAS_BALANCEMENT_MS = 80;

/**
 * T122b : pendant que la qualité lit la cadence de l'écran (un quart de seconde, sans aucun dessin), les plants et les véhicules se
 * taisent : leurs images ralentiraient un appareil modeste, qui passerait pour un écran bridé.
 */
export const sonde = { enCours: false };

/** Vrai si le balancement doit encore demander une image : récent geste ou animation, page visible. */
export function balancementEncore(derniereActiviteMs: number | null, maintenantMs: number, pageCachee: boolean): boolean {
  if (pageCachee || sonde.enCours || derniereActiviteMs === null) return false;
  return maintenantMs - derniereActiviteMs < DUREE_BALANCEMENT_MS;
}

/**
 * Posé par le balancement juste avant l'image qu'il a demandée, lu et effacé par la vue quand elle compte l'image : une image de
 * balancement n'est pas notée pour la qualité.
 */
export const imageDeBalancement = { attendue: false };

/** La vue note l'image sauf si c'était une image de balancement ; l'indicateur est effacé dans les deux cas. */
export function imageANoter(): boolean {
  const note = !imageDeBalancement.attendue;
  imageDeBalancement.attendue = false;
  return note;
}
