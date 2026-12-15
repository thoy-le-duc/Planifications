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
 *
 * ── T96 : importer un plan calé sur un bâtiment déjà placé (docs/backlog/T96-caler-import.md) ──
 *
 * Cœur : packages/core/src/placement/plan-prepare-cale.test.ts (elementsDejaPresents, poserPlanCale, ecartDeTailleCalage) ; écran :
 * ../import-plan-cale-editeur.test.tsx.
 * - Un élément du plan (bâtiment ou zone) déjà dans la ferme sous le même nom (genre pour genre) ne refuse plus le fichier : l'aperçu affiche
 *   `deja-presents-import-plan` (texte « N éléments déjà dans la ferme : ils ne seront pas recréés », « 1 élément déjà dans la ferme : il ne sera pas
 *   recréé » au singulier, puis la liste de leurs noms tels qu'écrits dans le plan). Ces éléments et leur contenu (sous-zones, zone abritée,
 *   planches) ne vont ni au brouillon ni en base, ne sont ni modifiés ni déplacés. `compte-import-plan` ne compte que ce qui sera créé.
 * - `calage-import-plan` : un <select> de nom accessible « Caler sur » (CHAMPS_IMPORT.calage), présent quand au moins un bâtiment du plan est dans la
 *   ferme : une option par tel bâtiment (value = son `ref` dans le plan, texte = son nom), la première choisie par défaut, puis l'option « Centre de
 *   la vue » (value = ''), le comportement de T95. Sans bâtiment commun : pas de select, ou select sur ''.
 * - Calé : le champ « Orientation du plan (°) » est absent, `retourner-import-plan` (bouton « Retourner de 180° », aria-pressed false puis true) est
 *   présent, le bouton de pose s'appelle « Poser … » (commence par « Poser »). « Centre de la vue » : champ d'orientation présent, pas de bouton « Retourner ».
 * - Écart de plus de 10 % de longueur ou de largeur entre le bâtiment de calage du plan et celui de la ferme : `ecart-taille-import-plan` (non bloquant)
 *   affiche les deux tailles (« 50 × 28,8 m », « 40 × 28,8 m »). Absent sinon.
 *
 * T96 relecture : un bâtiment dont la zone est écartée est écarté (ni créé, ni compté) ; dans `dessin-import-plan` chaque élément écarté (bâtiment, zone,
 * planche) porte data-ecarte="true" (estompé). Un nom porté par plusieurs bâtiments de la ferme n'est jamais proposé : `calage-ambigu-import-plan` (« 2 bâtiments
 * s'appellent Tunnel dans la ferme : renommez-en un pour caler dessus ») ; sans autre calage, retour à « Centre de la vue ». Longueur et largeur
 * inversées (10 % près) : le calage ajoute 90° et le dit dans `calage-quart-de-tour-import-plan` (texte avec « 90° »), sans `ecart-taille-import-plan`.
 *
 * ── T99 : calage en deux taps sur la photo (docs/backlog/T99-calage-deux-points.md) ──
 *
 * Cœur : packages/core/src/placement/plan-prepare-reperes.test.ts (reperes, reperesDuPlan, poserPlanDeuxPoints) ; écran : ../import-plan-deux-points-editeur.test.tsx.
 * - Plan qui a des repères (ceux du fichier, ou ceux par défaut de son plus grand bâtiment) : `calage-import-plan` (« Caler sur ») propose EN PREMIER « 2 points sur la
 *   photo » (value 'deux-points'), choisi par défaut ; les calages de T96 et « Centre de la vue » (value '') suivent. Plan sans bâtiment ni repères : pas de choix.
 * - Choix « 2 points sur la photo » : pas de champ d'orientation, pas de « Retourner de 180° » ; « Poser » (le bouton commence par « Poser ») ferme la fiche et ouvre
 *   `bandeau-calage-import` : « Touchez sur la photo : <nom du repère 1> », bouton « Abandonner » ; un clic sur la carte (`plan-placement`) : « Touchez : <nom du repère 2> » ;
 *   un second clic pose le plan (brouillon comme T95, `brouillon-serre`). Pendant les deux taps : rien n'est posé ni sélectionné. « Abandonner » : le bandeau disparaît,
 *   rien n'est posé ni écrit.
 * - Échelle hors de [0,8 ; 1,25] : rien n'est posé, `refus-calage-import` (role="alert") dit « Les deux points touchés ne correspondent pas au plan (échelle ×0,21) : recommencez »,
 *   le bandeau revient à la première étape. Échelle hors de [0,98 ; 1,02] : `echelle-import-plan` affiche « Plan mis à l'échelle ×1,07 » (non bloquant).
 */
/** T99 : les deux choix de « Caler sur » qui ne sont pas des bâtiments (valeur de l'option : 'deux-points' et ''). */
export const CHOIX_CALAGE = { deuxPoints: '2 points sur la photo', centre: 'Centre de la vue' } as const;
export const VALEUR_DEUX_POINTS = 'deux-points';

export const BOUTONS_IMPORT = {
  importer: 'Importer un plan',
  retourner: 'Retourner de 180°',
  abandonner: 'Abandonner',
  poser: 'Poser au centre de la vue',
  annuler: 'Annuler',
} as const;

export const CHAMPS_IMPORT = {
  orientation: 'Orientation du plan (°)',
  calage: 'Caler sur',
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
  // T96
  dejaPresents: 'deja-presents-import-plan',
  calage: 'calage-import-plan',
  retourner: 'retourner-import-plan',
  ecartTaille: 'ecart-taille-import-plan',
  calageAmbigu: 'calage-ambigu-import-plan',
  quartDeTour: 'calage-quart-de-tour-import-plan',
  // T99
  bandeau: 'bandeau-calage-import',
  refusCalage: 'refus-calage-import',
  echelle: 'echelle-import-plan',
} as const;
