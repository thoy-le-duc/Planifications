/**
 * Contrat d'écran de T111 (arbres, bassins, cours) dans l'éditeur de placement. Complète ./contrat.ts et ./contrat-import.ts.
 *
 * ── Plan ────────────────────────────────────────────────────────────────────────────────────
 * Chaque arbre vivant de la ferme : élément `arbre` (role="button", tabindex 0, data-id, data-x, data-y, data-rayon,
 * data-hauteur, data-sorte : valeurs AFFICHÉES, brouillon compris). Chaque surface : `surface-plan` (data-id, data-genre,
 * data-points, nom accessible qui contient son nom). Rien d'une autre ferme. Visibles aussi en lecture seule.
 *
 * ── Poser, déplacer, retirer (mode édition, gérant, plan déverrouillé, origine posée) ───────
 * « Ajouter » propose « Arbre » et « Bassin ou cour ».
 * - « Arbre » : panneau `arbre-pose` avec <select> « Sorte » (les cinq valeurs de SORTES_ARBRE, « feuillu » par défaut) et les
 *   <input type="number"> « Rayon de couronne (m) » et « Hauteur (m) ». UN tap sur le plan met l'arbre au brouillon à cet endroit
 *   (et ferme le panneau de pose). « Enregistrer » = UN porte.placer ; « Annuler » (`annuler-placement`) le défait.
 * - Un arbre choisi (focus ou toucher) se déplace au clavier (flèches ; Maj = 1 m) et au glissé, comme un bâtiment ; son panneau
 *   a « Retirer cet arbre » (au brouillon, écrit par « Enregistrer » : supprime_le).
 * - « Bassin ou cour » : panneau `surface-edition` avec <select> « Genre » (bassin, cour) et <input> « Nom » ; chaque tap pose un
 *   point ; « Terminer le contour » (3 points au moins), « Renoncer au tracé ». Puis « Enregistrer ». Une surface choisie a
 *   « Retirer cette surface ».
 * Plan verrouillé ou équipier : aucun de ces boutons.
 *
 * ── Import ──────────────────────────────────────────────────────────────────────────────────
 * `compte-import-plan` : data-arbres, data-surfaces (ce qui sera créé) ; son texte dit « 171 arbres » quand il y en a (rien de
 * changé sinon). `brouillon-serre` : data-arbres, data-surfaces. L'enregistrement écrit { sorte: 'arbre' | 'surface_plan' } dans
 * le même porte.placer que le reste. Déjà dans la ferme (decorDejaPresent) : ni compté, ni recréé. Au-delà de 500 écritures :
 * « Poser » désactivé, comme aujourd'hui.
 */
export const TESTID_ARBRES = {
  arbre: 'arbre',
  surface: 'surface-plan',
  pose: 'arbre-pose',
  surfaceEdition: 'surface-edition',
} as const;
export const BOUTONS_ARBRES = {
  ajouterArbre: 'Arbre',
  ajouterSurface: 'Bassin ou cour',
  retirerArbre: 'Retirer cet arbre',
  retirerSurface: 'Retirer cette surface',
  terminer: 'Terminer le contour',
  renoncer: 'Renoncer au tracé',
} as const;
export const CHAMPS_ARBRES = { sorte: 'Sorte', rayon: 'Rayon de couronne (m)', hauteur: 'Hauteur (m)', genre: 'Genre', nom: 'Nom' } as const;
