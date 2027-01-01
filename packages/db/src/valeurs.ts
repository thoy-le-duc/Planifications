/**
 * Valeurs permises des unions de T01, contrôlées en base par des CHECK.
 *
 * Chaque liste est vérifiée à la compilation contre le type de `@planif/core` : une valeur
 * ajoutée au domaine sans être ajoutée ici fait échouer `pnpm typecheck`.
 */
import type {
  CategorieEspece,
  CategorieIntervention,
  EquipementAbri,
  EtapeRealisee,
  FormeFertilisant,
  ModeItineraire,
  NatureObservation,
  Modification,
  MotifMouvementStock,
  NatureAssolement,
  OperationLigne,
  Proposition,
  RemplacementEvenement,
  SorteEmplacement,
  SourceSaisie,
  StatutProposition,
  StatutSerie,
  TypeAbri,
  TypeAncreSerie,
  GenreSurface,
  SorteArbre,
  NatureChemin,
  SortePointPlan,
  TypeBatiment,
  TypeEvenement,
  UniteFertilisant,
  UniteRecolte,
} from '@planif/core';
import type { CouvertureBatiment, CouvertureSerre } from '@planif/core/placement';

/** Liste non vide sans valeur manquante : `Manquantes` doit être `never`. */
type Complete<T extends string, L extends readonly T[]> = [Exclude<T, L[number]>] extends [never]
  ? L
  : { readonly valeursManquantes: Exclude<T, L[number]> };

function toutes<T extends string>() {
  return <const L extends readonly [T, ...T[]]>(liste: L & Complete<T, L>): L => liste;
}

export const TYPES_ABRI = toutes<TypeAbri>()(['plein_champ', 'tunnel', 'serre', 'hors_sol']);
export const TYPES_BATIMENT = toutes<TypeBatiment>()(['serre_tunnel', 'serre_chapelle', 'hangar', 'local', 'chambre_froide', 'magasin', 'autre']);
/** T128 : les types de serre, et les couvertures de chaque sorte de bâtiment (nulle : non précisée). */
export const TYPES_SERRE = ['serre_tunnel', 'serre_chapelle'] as const satisfies readonly TypeBatiment[];
export const COUVERTURES_SERRE = toutes<CouvertureSerre>()(['bache', 'verre', 'verre_solaire']);
export const COUVERTURES_BATIMENT = toutes<CouvertureBatiment>()(['tuile', 'tole_rouge', 'tole_grise', 'solaire']);
/** T61 : sortes d'un point du plan. */
export const SORTES_POINT_PLAN = toutes<SortePointPlan>()(['point_eau', 'repere']);
/** T133 : natures d'un chemin (nulle : chemin). */
export const NATURES_CHEMIN = toutes<NatureChemin>()(['route', 'chemin', 'piste']);
/** T111 : sortes d'arbre et genres de surface du plan. */
export const SORTES_ARBRE = toutes<SorteArbre>()(['feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste']);
export const GENRES_SURFACE = toutes<GenreSurface>()(['bassin', 'cour']);
export const SORTES_EMPLACEMENT = toutes<SorteEmplacement>()(['planche', 'rang', 'gouttiere']);
export const CATEGORIES_ESPECE = toutes<CategorieEspece>()([
  'legume',
  'petit_fruit',
  'fruit',
  'fleur',
  'aromatique',
  'engrais_vert',
]);
export const UNITES_RECOLTE = toutes<UniteRecolte>()(['kg', 'botte', 'piece', 'barquette']);
export const MODES_ITINERAIRE = toutes<ModeItineraire>()(['semis_direct', 'plant_maison', 'plant_achete']);
export const TYPES_ANCRE = toutes<TypeAncreSerie>()(['semis', 'plantation', 'debut_recolte']);
export const STATUTS_SERIE = toutes<StatutSerie>()(['prevue', 'en_cours', 'terminee', 'abandonnee']);
export const NATURES_ASSOLEMENT = toutes<NatureAssolement>()(['prevu', 'passe_saisi', 'passe_importe']);
export const TYPES_EVENEMENT = toutes<TypeEvenement>()([
  'realise',
  'recolte',
  'intervention',
  'irrigation',
  'traitement',
  'observation',
  'etat_abri',
]);
/** T58 : équipements d'un abri (détail des événements `etat_abri`, `zone.equipements_abri`). */
export const EQUIPEMENTS_ABRI = toutes<EquipementAbri>()(['ouvrants_lateraux', 'ouvrants_faitage', 'portes', 'chauffage', 'voile']);
export const SOURCES_SAISIE = toutes<SourceSaisie>()(['tap', 'voix', 'agent', 'photo', 'import']);
export const SORTES_REMPLACEMENT = toutes<RemplacementEvenement['sorte']>()(['correction', 'annulation']);
export const ETAPES_REALISEES = toutes<EtapeRealisee>()(['semis_pepiniere', 'semis_direct', 'plantation', 'arrachage']);
export const NATURES_OBSERVATION = toutes<NatureObservation>()(['ravageur', 'maladie', 'stade', 'autre']);
export const CATEGORIES_INTERVENTION = toutes<CategorieIntervention>()([
  'travail_sol',
  'couverture',
  'fertilisation',
  'amendement',
  'entretien',
]);
export const MOTIFS_MOUVEMENT = toutes<MotifMouvementStock>()(['recolte', 'vente', 'perte', 'ajustement']);
// T195 : unités et motifs d'un mouvement de produit phyto, ceux du cœur.
export { MOTIFS_MOUVEMENT_PHYTO, UNITES_STOCK_PHYTO } from '@planif/core';
export const SOURCES_PROPOSITION = toutes<Proposition['source']>()(['voix', 'agent', 'photo']);
export const STATUTS_PROPOSITION = toutes<StatutProposition>()(['en_attente', 'validee', 'rejetee']);
export const OPERATIONS_LIGNE = toutes<OperationLigne>()(['creation', 'modification', 'suppression']);
/** Tables visées par le journal des modifications : les noms d'entité de T01, tels quels. */
export const TABLES_MODIFIABLES = toutes<Modification['table']>()([
  'Ferme',
  'Zone',
  'Emplacement',
  'SecteurIrrigation',
  'SecteurEmplacement',
  'Famille',
  'Espece',
  'Variete',
  'Itineraire',
  'Saison',
  'Serie',
  'Plantation',
  'Campagne',
  'Occupation',
  'Assolement',
  'Evenement',
  'ArticleStock',
  'MouvementStock',
  'ProduitPhyto',
  'ProduitFertilisant',
  'RecetteFertirrigation',
  'Proposition',
  'TypeIntervention',
  'Batiment',
]);

/** Rôle d'un membre dans une ferme (T09). Pas d'union dans T01 : la liste fait foi. */
export const ROLES_MEMBRE = ['gerant', 'equipier'] as const;
export type RoleMembre = (typeof ROLES_MEMBRE)[number];

/**
 * État d'un membre (T09, relecture sécurité) : « invite » tant que l'invité n'a pas réussi une
 * connexion après son invitation, « accepte » ensuite. Seul un membre accepté est membre actif.
 */
export const ETATS_MEMBRE = ['invite', 'accepte'] as const;
export type EtatMembre = (typeof ETATS_MEMBRE)[number];

/** Opérations de la file d'écritures de PowerSync (`CrudEntry.op`), reçues par POST /sync/upload (T10). */
export const OPERATIONS_SYNCHRO = ['PUT', 'PATCH', 'DELETE'] as const;
export type OperationSynchro = (typeof OPERATIONS_SYNCHRO)[number];

/** T54 : forme et unité d'un produit fertilisant. */
export const FORMES_FERTILISANT = toutes<FormeFertilisant>()(['solide', 'liquide']);
export const UNITES_FERTILISANT = toutes<UniteFertilisant>()(['kg', 't', 'L', 'm3']);
