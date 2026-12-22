/**
 * T118 (règle 6) — la batterie : les véhicules ne bougent que quand on regarde. L'animation tourne jusqu'à 10 s après le dernier geste
 * (toucher, molette, clavier), repart au geste suivant et s'arrête dès que l'onglet est caché ; une fois figée, la vue ne redessine
 * plus rien (rendu à la demande, comme T103). Pur : ni React ni three.
 */

/** Durée (ms) pendant laquelle l'animation continue après le dernier geste. */
export const PAUSE_ANIMATION_MS = 10_000;
/** Écart (ms) entre deux images d'animation : environ 30 images par seconde, assez pour un décor lent. */
export const PAS_ANIMATION_MS = 33;

/** Vrai si l'animation doit encore demander une image : geste récent, page visible, lecture de la saison à l'arrêt (`suspendu` : elle tourne). */
export function animationEncore(dernierGesteMs: number | null, maintenantMs: number, pageCachee: boolean, suspendu = false): boolean {
  if (pageCachee || suspendu || dernierGesteMs === null) return false;
  return maintenantMs - dernierGesteMs < PAUSE_ANIMATION_MS;
}

const PLAFOND_S = 0.25;

/** Secondes écoulées depuis l'image précédente (le mouvement suit le temps, pas les images), plafonnées : une reprise ne fait pas sauter les véhicules. */
export function tempsEcoule(precedentMs: number | null, maintenantMs: number): number {
  if (precedentMs === null) return 0;
  return Math.min(PLAFOND_S, Math.max(0, (maintenantMs - precedentMs) / 1000));
}
