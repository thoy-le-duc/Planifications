/**
 * Contrat de T112b — l'action « Regrouper en un module » de l'éditeur de placement (docs/backlog/T112b-module-enregistre.md, périmètre
 * `apps/web/src/ecrans/placement/`). Cœur pur : packages/core/src/placement/module.ts ; écran : ../regrouper-module-editeur.test.tsx.
 *
 * ── L'action ─────────────────────────────────────────────────────────────────────────────────
 *
 * Mode édition, gérant, plan déverrouillé, origine posée (comme « Ajouter ») : un bouton « Regrouper en un module » (`regrouper-module`),
 * directement dans l'éditeur ou, s'il est rangé là, après avoir touché « Ajouter » ; absent en lecture seule (plan verrouillé, équipier).
 * Il ouvre la fiche (role="dialog", nom accessible « Regrouper en un module », data-testid `fiche-module`) :
 *   - `choix-serre-module` : une case à cocher par serre (tunnel ou chapelle) non supprimée, nommée d'après la serre, data-id = id du bâtiment ;
 *   - `nom-module` : <input> du nom du module, vide ou pré-rempli ; sans nom lisible, « Regrouper » est désactivé ;
 *   - `apercu-module` : dès que le choix s'aligne, le texte de `regrouperEnModule(...).resume`, par exemple « 3 serres regroupées : 6 chapelles ×
 *     3 tronçons, 18 zones » ; RIEN n'est écrit tant qu'on n'a pas touché « Regrouper » ;
 *   - `refus-module` (role="alert") : le refus du cœur en français (orientation, largeur de chapelle, décalage, écarts inégaux…) ou celui de
 *     l'écran (une zone abritante qui porte encore des planches, ou un historique : le message contient « planche ») ; « Regrouper » est alors
 *     désactivé et rien n'est écrit ;
 *   - les boutons « Regrouper » (confirmer) et « Annuler » (ferme la fiche sans rien changer).
 * « Regrouper » : ferme la fiche, un seul `porte.placer` (module, zones réparentées avec leurs chapelles, anciennes serres et zones retirées,
 * dans un ordre que le serveur accepte), puis `annuler-placement` défait tout en un second appel.
 */
export const TESTID_MODULE = {
  fiche: 'fiche-module',
  choix: 'choix-serre-module',
  nom: 'nom-module',
  apercu: 'apercu-module',
  refus: 'refus-module',
} as const;

export const BOUTONS_MODULE = {
  regrouper: 'Regrouper en un module',
  confirmer: 'Regrouper',
  annuler: 'Annuler',
} as const;
