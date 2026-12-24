/**
 * Placement réel (T28a, Q30-Q31 ; docs/modele-donnees.md, v1.x) : repère local de la ferme,
 * repère des zones, emprise des bâtiments, et règles d'un placement (rejouées par le serveur,
 * T28s). Pur : ni base, ni réseau, ni horloge.
 *
 * Les types `PointLocal`, `Degres`, `TypeBatiment` viennent du domaine (domaine/entites.ts).
 */
export {
  RAYON_TERRESTRE_M,
  coinsEmprise,
  depuisRepereZone,
  repereZone,
  versGeographique,
  versLocal,
  versRepereZone,
  type Coins,
  type RepereZone,
} from './repere.ts';
export {
  AIRE_MIN_M2,
  CONTOUR_SOMMETS_MAX,
  CONTOUR_SOMMETS_MIN,
  DISTANCE_MAX_ORIGINE_M,
  PLAFONDS_BATIMENT,
  TYPES_BATIMENT,
  validerContour,
  type CodeErreurPlacement,
  type EntreePlacementBatiment,
  type EntreePlacementEmplacement,
  type EntreePlacementZone,
  type ErreurPlacement,
  type PlacementBatiment,
  type PlacementEmplacement,
  type PlacementZone,
  type ResultatPlacement,
} from './validation.ts';
export { rectangleEnglobantMinimal, type RectangleEnglobant } from './rectangle.ts';
export { validerPlacement } from './ligne.ts';
// T61 : chemins, points du plan (point d'eau, repère) et rangement des outils.
export {
  CHEMIN_POINTS_MAX,
  CHEMIN_POINTS_MIN,
  NATURES_CHEMIN,
  NOM_CHEMIN_MAX,
  NOM_OUTIL_MAX,
  NOM_PLACE_RANGEMENT_MAX,
  NOM_POINT_PLAN_MAX,
  PLAFOND_LARGEUR_CHEMIN_M,
  SORTES_POINT_PLAN,
  libelleRangement,
  nomComparable,
  natureDeChemin,
  nomDeChemin,
  trouverOutil,
  validerChemin,
  validerOutil,
  validerPlaceRangement,
  validerPointPlan,
  type CheminValide,
  type NatureChemin,
  type OutilValide,
  type PlaceRangementValide,
  type PointPlanValide,
  type SortePointPlan,
} from './chemins.ts';
// T111 : arbres, bassins et cours du plan.
export {
  ARBRES_MAX_PAR_FERME,
  ARBRE_HAUTEUR_MAX_M,
  ARBRE_HAUTEUR_MIN_M,
  ARBRE_RAYON_MAX_M,
  ARBRE_RAYON_MIN_M,
  GENRES_SURFACE,
  NOM_GROUPE_ARBRE_MAX,
  NOM_SURFACE_MAX,
  SORTES_ARBRE,
  validerArbre,
  validerSurfacePlan,
  type ArbreValide,
  type GenreSurface,
  type SorteArbre,
  type SurfacePlanValide,
} from './arbres.ts';
// T85 : la parcelle d'une zone dessinée depuis ses planches.
export {
  LARGEUR_PLANCHE_PAR_DEFAUT_M,
  PASSE_PIED_MAX_CM,
  PASSE_PIED_PAR_DEFAUT_CM,
  parcelleDepuisPlanches,
  type Parcelle,
  type PlancheDeParcelle,
  type PlancheRangee,
} from './parcelle.ts';
// T86 : les sous-zones d'une serre en bandes, et le rangement de leurs planches.
export { bandesDeSerre, rangerDansBande, rangerDansCase, type BandeSerre, type RangementDeBande, type SousZoneDeSerre } from './bandes.ts';
// T88 : une serre découpée en cases (chapelles × tronçons, allées entre les tronçons).
export {
  GRILLE_SERRE,
  aUneGrille,
  casesDeSerre,
  comparerNoms,
  dimensionsGrille,
  reunirCases,
  type CaseSerre,
  type DimensionsGrille,
  type GrilleSerre,
  type ResultatCases,
} from './cases.ts';
// T127 : la forme réelle d'une grande serre (tronçons inégaux, cases absentes, allées intérieures) ; la règle « dans la serre ».
export { lireGrilleDetail, type ExceptionDeCase, type GrilleDetail } from './grille-detail.ts';
export { bandesContinues, contourDeSerre, dansLaSerre, empriseDeSerre, placeDansLaGrille, type BandeContinue, type EmpriseDeSerre, type PlaceDeZone } from './grille-emprise.ts';
export { placeReduite } from './grille-regles.ts';
// T128 : la couverture d'un bâtiment (bâche, verre, tuile, tôle, panneaux solaires).
export { COUVERTURES_BATIMENT, COUVERTURES_SERRE, couvertureAcceptee, couverturesDe, lireCouverture, type Couverture, type CouvertureBatiment, type CouvertureSerre } from './couverture.ts';
// T89 : la fiche « Serre ou tunnel » (valeurs par défaut, résumé, type et noms des zones).
export {
  DEFAUTS_SERRE,
  PLANCHES_PAR_ZONE_MAX,
  defautsSerre,
  erreurFicheSerre,
  nombrePlanchesParDefaut,
  nomsDesZones,
  resumeSerre,
  typeDeSerre,
  type FicheSerre,
  type MesuresSerre,
  type PlanchesDeSerre,
  type ResumeSerre,
} from './serre-fiche.ts';
// T90 : dupliquer une serre ou une parcelle (noms et positions des copies).
export {
  COPIES_MAX,
  COPIES_PAR_DEFAUT,
  ECART_PAR_DEFAUT_M,
  decalageDeCopie,
  erreurDuplication,
  largeurDuContour,
  nomsDesCopies,
  positionsDesCopies,
  type CopiePositionnee,
} from './duplication.ts';
// T95 : un plan préparé (fichier JSON) : lecture stricte, conflits de noms, limites de l'appli, pose.
export {
  CHEMINS_MAX_PLAN,
  ECRITURES_MAX_PLAN,
  ELEMENTS_DECOR_MAX_PLAN,
  NOM_PLAN_MAX,
  TAILLE_MAX_PLAN_OCTETS,
  ECHELLE_MAX,
  ECHELLE_MIN,
  REPERES_DISTANCE_MIN_M,
  centreDuPlan,
  cheminsDejaPresents,
  decorDejaPresent,
  ecartDeTailleCalage,
  echelleDuCalage,
  elementsDejaPresents,
  elementsTropLoin,
  lirePlanPrepare,
  nomDePlan,
  poserPlan,
  poserPlanCale,
  poserPlanDeuxPoints,
  reperesDuPlan,
  quartDeTourCalage,
  refusDeLAppli,
  reperesDesZones,
  zonesEnConflit,
  zonesSansContour,
  type CalageDuPlan,
  type CheminDeLaFerme,
  type DecorDeLaFerme,
  type PlanChemin,
  type PlanArbre,
  type PlanSurface,
  type ElementsDejaPresents,
  type FermeDeLImport,
  type GrillePlan,
  type PlanBatiment,
  type PlanPlanche,
  type PlanPose,
  type PlanPrepare,
  type PlanZone,
  type ChapellesPlan,
  type Repere,
  type ResultatDeuxPoints,
  type PoseDuPlan,
  type RectanglePose,
  type ResultatLecturePlan,
} from './plan-prepare.ts';
// T97 : retirer un bâtiment, vider le plan (ce qui est retiré, ce qui est gardé et pourquoi).
export { calculerRetrait, type ComptesRetrait, type FermePourRetrait, type PorteeRetrait, type Retrait, type TableRetrait } from './retrait.ts';
// T112 : regrouper des serres alignées en un module (un seul bâtiment, ses zones sur des chapelles), et l'annuler.
export {
  appliquerModule,
  defaireModule,
  rectanglesDeZones,
  regrouperEnModule,
  type BatimentPourModule,
  type FermePourModule,
  type ModuleCree,
  type ResultatModule,
  type ZoneDuModule,
  type ZonePourModule,
} from './module.ts';
