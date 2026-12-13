/**
 * Contrat de T95 — « Importer un plan préparé » (docs/backlog/T95-importer-un-plan.md). Complète ./contrat.ts (éditeur) et ./contrat-serre.ts
 * (T89 : brouillon `brouillon-serre`, « Enregistrer », « Annuler »). Lecture et pose (pur) : packages/core/src/placement/plan-prepare.test.ts ;
 * écran : ../import-plan-editeur.test.tsx ; chargement à la demande : ../import-plan-chargement.test.ts.
 *
 * ── Le bouton ────────────────────────────────────────────────────────────────────────────────
 *
 * Le menu « Ajouter » (mode édition, gérant, plan déverrouillé, origine posée) propose un quatrième bouton « Importer un plan », après les trois de T89.
 * Absent en lecture seule (plan verrouillé, équipier) comme « Ajouter » lui-même.
 *
 * ── La fiche (role="dialog", nom accessible « Importer un plan », data-testid `fiche-import-plan`) ──
 *
 * Chargée à la demande par `import('./import-plan.tsx')` depuis EditeurPlacement.tsx (jamais d'import statique : budget de démarrage inchangé).
 * - `fichier-plan` : <input type="file" accept=".json,application/json"> ; un événement `change` avec un fichier le lit EN LOCAL (aucun envoi,
 *   aucun stockage hors du brouillon). Un fichier de plus de 1 Mo (file.size) est refusé avant toute lecture.
 * - Refus (fichier illisible, erreurs de lirePlanPrepare, plus de 500 éléments, noms de zones déjà présents dans la ferme) : un élément
 *   `erreurs-import-plan` (role="alert") qui contient CHAQUE message, un par élément enfant `erreur-import-plan` ; pour un conflit de noms, le
 *   message contient chaque nom en conflit. Dans ce cas : pas d'aperçu et « Poser au centre de la vue » est absent ou désactivé. Choisir un autre
 *   fichier remplace l'état de la fiche (les erreurs disparaissent si le nouveau fichier est bon).
 * - Plan accepté : `nom-import-plan` (le nom du plan, en TEXTE : jamais de HTML interprété), `compte-import-plan` (texte « 1 bâtiment, 3 zones,
 *   3 planches », pluriels accordés ; attributs data-batiments, data-zones, data-planches), `dessin-import-plan` (le dessin simple du plan,
 *   un <svg> ou un <canvas>), le champ <input type="number"> « Orientation du plan (°) » (0 par défaut ; valide de 0 à 359), et les boutons
 *   « Poser au centre de la vue » et « Annuler » (ferme la fiche sans rien changer).
 * - Orientation hors de 0 à 359 ou illisible : « Poser au centre de la vue » désactivé, message `aide-import-plan`.
 * - T95 relecture : `avertissement-import-plan` (non bloquant, absent s'il n'y a rien à dire) : « 2 planches sont hors de la case ou du contour de
 *   leur zone », attribut data-planches = le compte. Un élément à plus de 5 000 m de l'origine après la pose, ou une hauteur arrondie à 0 :
 *   refus (aide-import-plan / erreurs-import-plan).
 * - « Poser au centre de la vue » : ferme la fiche, met TOUT au brouillon (rien n'est écrit) : le centre du rectangle englobant du plan va au
 *   centre de la vue (`data-centre` de l'éditeur), le plan tourne de l'orientation choisie autour de ce centre (poserPlan du cœur). Le
 *   brouillon est celui d'une serre créée par la fiche (T89) : `brouillon-serre` compte data-batiments, data-zones (de premier niveau),
 *   data-sous-zones, data-emplacements ; « Abandonner les changements » retire tout.
 * - « Enregistrer » : UN SEUL porte.placer (avecCreation), puis « Annuler » (`annuler-placement`) défait tout, comme pour T89.
 */
export const BOUTONS_IMPORT = {
  importer: 'Importer un plan',
  poser: 'Poser au centre de la vue',
  annuler: 'Annuler',
} as const;

export const CHAMPS_IMPORT = {
  orientation: 'Orientation du plan (°)',
} as const;

export const TESTID_IMPORT = {
  fiche: 'fiche-import-plan',
  fichier: 'fichier-plan',
  erreurs: 'erreurs-import-plan',
  erreur: 'erreur-import-plan',
  nom: 'nom-import-plan',
  compte: 'compte-import-plan',
  dessin: 'dessin-import-plan',
  aide: 'aide-import-plan',
  avertissement: 'avertissement-import-plan',
} as const;
