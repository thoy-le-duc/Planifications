/**
 * Contrat T127 — une grande serre est un seul bâtiment (docs/backlog/T127-serre-en-un-seul-batiment.md).
 * La même forme, aux mêmes noms, partout : base, cœur, schéma local, envoi au serveur, export.
 *
 * ── Base (packages/db), synchro (packages/sync, powersync, apps/api) ────────────────────────────
 *
 *   batiment.grille_detail   jsonb, facultative, nulle par défaut. Migration GÉNÉRÉE, additive.
 *     CHECK : nulle, ou objet JSON avec nb_chapelles renseigné.
 *   Schéma local : texte (le JSON). Règles PowerSync inchangées (SELECT * FROM batiment).
 *   `ValeursBatiment.grille_detail?: GrilleDetail | null` (porte.placer) ; au serveur, le texte JSON (comme `contour`).
 *   L'annulation rendue par la porte remet la valeur d'avant, nulle comprise.
 *
 * ── Valeur ──────────────────────────────────────────────────────────────────────────────────────
 *
 *   { troncons_m: number[], allees_m: number[], exceptions: ExceptionDeCase[] }
 *   - mètres au millimètre (plus de 3 décimales : refusé) ; les sommes se comparent en millimètres entiers.
 *   - troncons_m : une longueur par tronçon, de y négatif vers y positif ; sa taille = nb_troncons.
 *   - allees_m : une largeur par intervalle (taille = troncons − 1) ; somme tronçons + allées = longueur_m.
 *   - exceptions : les cases absentes ou raccourcies, { troncon, chapelle_debut, chapelle_fin, debut_m, longueur_m },
 *     comptées de 1 ; debut_m depuis le début (côté y négatif) du tronçon ; longueur_m = 0 (et debut_m = 0) : absente.
 *     Triées par tronçon puis chapelle ; chapelles voisines de même début et même longueur réunies ; aucun chevauchement.
 *   - Colonnes de compatibilité (téléphone d'avant) : nb_chapelles, nb_troncons restent remplis ; largeur_allee_m = la
 *     moyenne des allées arrondie au millimètre (null avec un seul tronçon).
 *   - Grille simple (tronçons égaux au millimètre près, allées égales, aucune exception) : la valeur normalisée est NULLE.
 *
 * ── Cœur (@planif/core/placement) ───────────────────────────────────────────────────────────────
 *
 *   type GrilleDetail, ExceptionDeCase (ci-dessous) ; `GrilleSerre.grilleDetail?: GrilleDetail | null`.
 *   validerPlacement({ table: 'batiment', ligne }) : lit `ligne.grille_detail` (objet ; absente = nulle), rend
 *     `valeur.grille_detail` normalisée (omise ou nulle pour une grille simple : les tests existants restent verts).
 *     Refusés, sans exception : forme illisible, somme fausse, tailles qui ne suivent pas nb_troncons, exception hors grille
 *     ou hors de son tronçon, exceptions qui se chevauchent, serre en morceaux sans contact (un coin ne suffit pas).
 *   casesDeSerre : seules les cases présentes sont rendues, à leur vraie longueur et leur vrai centre ; chapelle et troncon
 *     gardent leur numéro. Une zone placée sur une case absente est dans `sansCase`.
 *   dansLaSerre(serre: GrilleSerre, point: { x, y }): boolean — repère du bâtiment, bords compris ; LA seule règle
 *     « dans la serre » : cases présentes, et pour chaque chapelle l'allée entre deux cases qui la touchent toutes deux
 *     (l'une finit au bout de son tronçon, l'autre commence au début du sien). Une allée bordée d'un seul côté est dehors.
 *   regrouperEnModule : accepte des tronçons de longueurs différentes, des allées différentes et des cases absentes ou
 *     raccourcies, serres côte à côte ET bout à bout ; `batiment.grilleDetail` (omis ou nul si la grille est simple).
 *     `BatimentPourModule.grilleDetail?: GrilleDetail | null`.
 *
 * ── Export ──────────────────────────────────────────────────────────────────────────────────────
 *
 *   TABLES_EXPORTEES.batiment.grille_detail : type 'json', description en mètres.
 *
 * ── Appli (apps/web) ────────────────────────────────────────────────────────────────────────────
 *
 *   plan/calculs.ts : `BatimentPlan.grilleDetail` lu de la colonne (absent si nulle).
 *   plan3d/scene.ts, grille détaillée seulement (absent sinon : rendu au pixel près) :
 *     - `BatimentScene.pans?: { nef, x, z, largeur, profondeur }[]` : en mètres de scène, une bâche (et ses deux pignons) par
 *       bande continue d'une chapelle. Une chapelle présente des deux côtés d'une allée n'a qu'UN pan : aucun mur à l'allée.
 *     - le socle de la zone abritée a un `contour` : l'emprise réelle ; structure (poteaux, gouttières, sol d'allée) dedans.
 *   plan3d/pointage.ts : `boitesDeScene(scene: { socles, batiments }, epaisseurSocle): BoiteZone[]` — les boîtes de
 *     pointage des socles et des bâtiments (les planches restent à Vue3d) ; rien à toucher dans la découpe.
 */

export interface ExceptionDeCase {
  readonly troncon: number;
  readonly chapelle_debut: number;
  readonly chapelle_fin: number;
  readonly debut_m: number;
  readonly longueur_m: number;
}

export interface GrilleDetail {
  readonly troncons_m: readonly number[];
  readonly allees_m: readonly number[];
  readonly exceptions: readonly ExceptionDeCase[];
}

/** La serre du ticket : 13 chapelles de 9,60 m, 118,10 m + 4,80 m + 177,90 m. */
export const GRILLE_GRANDE_SERRE: GrilleDetail = {
  troncons_m: [118.1, 177.9],
  allees_m: [4.8],
  exceptions: [
    { troncon: 2, chapelle_debut: 10, chapelle_fin: 10, debut_m: 47.1, longueur_m: 130.8 },
    { troncon: 2, chapelle_debut: 11, chapelle_fin: 13, debut_m: 0, longueur_m: 0 },
  ],
};

export const MESURES_GRANDE_SERRE = { longueurM: 300.8, largeurM: 124.8, nbChapelles: 13, nbTroncons: 2, largeurAlleeM: 4.8 } as const;

/**
 * Points (repère du bâtiment) : x = −62,4 + 9,6 × (chapelle − 0,5) ; y de −150,4 à +150,4 ; tronçon 1 jusqu'à −32,3,
 * allée jusqu'à −27,5, tronçon 2 ensuite ; la chapelle 10 du tronçon 2 commence à +19,6.
 */
export const POINTS_DEDANS: readonly (readonly [string, number, number])[] = [
  ['tronçon 1, chapelle 1', -57.6, -90],
  ['tronçon 1, chapelle 13', 57.6, -90],
  ['allée, chapelle 1', -57.6, -30],
  ['allée, chapelle 9', 19.2, -30],
  ['tronçon 2, chapelle 9', 19.2, 100],
  ['chapelle 10 nord', 28.8, 100],
];
export const POINTS_DEHORS: readonly (readonly [string, number, number])[] = [
  ['découpe, chapelle 10 avant son début', 28.8, 0],
  ['découpe, chapelle 11', 38.4, 100],
  ['découpe, chapelle 13', 57.6, 0],
  ['allée devant la découpe, chapelle 10', 28.8, -30],
  ['allée devant la découpe, chapelle 12', 48, -30],
  ['hors du bâtiment', 0, 151],
];
