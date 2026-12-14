/**
 * Contrat de T97 — « Retirer ce bâtiment » et « Vider le plan » (docs/backlog/T97-retirer-plan.md). Complète ./contrat.ts (éditeur) ; calcul pur :
 * packages/core/src/placement/retrait.test.ts ; écran : ../retrait-editeur.test.tsx ; serveur : apps/api/src/sync/plan-retrait.integration.test.ts.
 *
 * ── Les deux gestes (mode édition, gérant, plan déverrouillé ; absents en lecture seule : équipier, plan verrouillé) ──
 * - « Retirer ce bâtiment » : bouton du panneau (`panneau-placement`) d'un bâtiment sélectionné de la ferme (pas d'un bâtiment du brouillon).
 * - « Vider le plan » : bouton de l'éditeur, sur sa barre ou dans son menu « Ajouter » (les tests ouvrent « Ajouter » si le bouton n'est pas déjà visible).
 * Chacun ouvre, sans rien écrire, la confirmation (chargée à la demande : jamais d'import statique dans le morceau de l'éditeur).
 *
 * ── La confirmation (role="dialog", data-testid `confirmation-retrait`, nom accessible « Retirer ») ──
 * - `comptes-retrait` : le résumé du cœur (« 1 bâtiment, 1 zone, 5 planches, 1 lieu de rangement seront retirés ») ; attributs data-batiments,
 *   data-zones, data-planches, data-chemins, data-points, data-lieux (nombres).
 * - `garde-retrait` : un élément par zone gardée, texte « Gardé : Manon 1 (2 séries) » (nom puis raison entre parenthèses, raison du cœur).
 * - Boutons « Retirer » et « Garder tout » (BOUTONS_RETRAIT). « Garder tout » ferme la confirmation sans rien écrire.
 * - Plus de 500 écritures : `refus-retrait` (role="alert") avec le message du cœur ; « Retirer » absent ou désactivé ; rien n'est écrit.
 *
 * ── Écriture ──
 * « Retirer » : UN SEUL porte.placer (soft delete par supprime_le, jamais de DELETE), puis `annuler-placement` (« Annuler l'enregistrement »)
 * rétablit tout (supprime_le remis à null). Séries, occupations, plantations, assolements, récoltes (évènements) ne bougent pas.
 */
export const BOUTONS_RETRAIT = {
  retirerBatiment: 'Retirer ce bâtiment',
  viderPlan: 'Vider le plan',
  retirer: 'Retirer',
  garderTout: 'Garder tout',
} as const;

export const TESTID_RETRAIT = {
  confirmation: 'confirmation-retrait',
  comptes: 'comptes-retrait',
  garde: 'garde-retrait',
  refus: 'refus-retrait',
} as const;
