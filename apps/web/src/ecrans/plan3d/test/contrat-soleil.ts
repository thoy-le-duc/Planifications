/**
 * T100 — contrat du soleil dans la vue 3D (docs/backlog/T100-soleil-jour-nuit.md).
 *
 * ── Cœur (packages/core/src/soleil/) : voir soleil.test.ts ───────────────────────────────────
 * ── Vue 3D (DOM), lue par apps/web/e2e/vue-3d-soleil.e2e.ts ─────────────────────────────────
 * Dans la barre d'outils, à côté du choix de la semaine :
 *   - `soleil-maintenant` : bouton à bascule (`aria-pressed`) : l'heure réelle, mise à jour chaque minute. T122b : éteint à l'ouverture
 *     (la 3D s'ouvre dans une belle lumière de jour, quelle que soit l'heure) ; le toucher encore ramène à cette lumière ;
 *   - `curseur-heure` : curseur de 0 à 96 (quarts d'heure, de 0 h à 24 h) ; le toucher quitte « Maintenant » ;
 *   - `heure-3d` : l'heure choisie, « 6 h 00 ».
 * `vue-3d` porte : `data-soleil-mode` = 'jour' (à l'ouverture) | 'maintenant' | 'curseur', `data-soleil-hauteur` = hauteur du soleil en degrés (une décimale),
 *   `data-soleil-nuit` = 'oui' | 'non', `data-ciel-haut` = couleur du haut du dégradé du ciel (#rrggbb).
 */
export const TESTID_SOLEIL = {
  maintenant: 'soleil-maintenant',
  curseur: 'curseur-heure',
  heure: 'heure-3d',
} as const;

export const ATTRIBUTS_SOLEIL = {
  mode: 'data-soleil-mode',
  hauteur: 'data-soleil-hauteur',
  nuit: 'data-soleil-nuit',
  cielHaut: 'data-ciel-haut',
} as const;
