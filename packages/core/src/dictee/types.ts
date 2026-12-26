/** T105 — types de la dictée. Contrat : ./test/contrat.ts ; en plus : le jour dicté et les dates à choisir. */
import type { EquipementAbri, NatureObservation } from '../domaine/index.ts';
import type { GroupePlanches, PrecisionDatePlantation, SurPlan } from '../plantation/index.ts';
import type { Question } from '../outils/catalogue.ts';
import type { ProblemeDate, TempsDicte } from './dates.ts';

export type { TempsDicte };

/** 'arracher' (T154) : une plantation pérenne ; 'traiter' (T143b) : un traitement phyto ; 'irriguer' à 'observer' (T143d) : les saisies de terrain. Un téléphone d'avant ne sait pas les afficher (`DemandeDictee.gestes`). */
export type TypeAction = 'planter' | 'semer' | 'recolter' | 'fait' | 'arracher' | 'traiter' | 'irriguer' | 'fertiliser' | 'abri' | 'observer';
export type SemisDicte = 'place' | 'pepiniere';
export type UniteDictee = 'kg' | 'botte' | 'piece' | 'barquette';

export type Gravite = 'faible' | 'moyenne' | 'forte';

/** T143b — ce qui est dit d'une saisie, tel quel ; null : pas dit, jamais remplacé par une valeur par défaut. */
export interface MotsDits {
  readonly produit: string | null;
  readonly dose: number | null;
  readonly doseUnite: string | null;
  readonly surface: number | null;
  /** Le motif : maladie ou ravageur visé. */
  readonly cible: string | null;
  readonly operateur: string | null;
  /** T143d (absents : serveur d'avant) — la vanne, par son numéro ou son nom ; la durée en minutes ; la recette d'une fertirrigation ; le volume en m³. */
  readonly vanne?: string | null;
  readonly duree?: number | null;
  readonly recette?: string | null;
  readonly volume?: number | null;
  /** T143d — l'équipement d'un abri ; vrai : ouvert, allumé, posé. */
  readonly equipement?: EquipementAbri | null;
  readonly actif?: boolean | null;
  /** T143d — une observation. */
  readonly nature?: NatureObservation | null;
  readonly gravite?: Gravite | null;
  readonly note?: string | null;
}

/** Une action telle que le modèle doit la rendre : des mots, jamais d'identifiant ni de date. */
export interface ActionModele {
  readonly type: TypeAction;
  readonly espece?: string | null;
  readonly variete?: string | null;
  readonly zone?: string | null;
  readonly planches?: readonly string[] | null;
  readonly rangs?: readonly number[] | null;
  readonly decalageJours?: number | null;
  /** Le jour nommé ou la semaine tels que dictés : « jeudi », « lundi prochain », « semaine 15 ». */
  readonly quand?: string | null;
  /** Le temps du verbe, quand il s'entend (« j'ai planté », « je planterai »). */
  readonly temps?: TempsDicte | null;
  /** 'semer' : le lieu du semis, seulement s'il est dit. */
  readonly semis?: SemisDicte | null;
  readonly quantite?: number | null;
  readonly unite?: UniteDictee | null;
  readonly tache?: string | null;
  /** T142 — plantation pérenne : l'année, si elle est dite. */
  readonly annee?: number | null;
  /** « les 13 rangs à droite » : le côté et le nombre. */
  readonly cote?: 'droite' | 'gauche' | null;
  readonly nombre?: number | null;
  /** « le reste », « les rangs restants ». */
  readonly reste?: boolean | null;
  /** T144 — un nombre de plants à mettre en place : « j'ai 300 plants de tomates ». */
  readonly plants?: number | null;
  /** T143b — 'traiter' : des mots et des nombres dits (`MotsDits`) ; jamais de délai avant récolte. */
  readonly produit?: string | null;
  readonly dose?: number | null;
  readonly doseUnite?: string | null;
  readonly surface?: number | null;
  readonly cible?: string | null;
  readonly operateur?: string | null;
  /** T143d — 'irriguer', 'abri', 'observer' (`MotsDits`). */
  readonly vanne?: string | null;
  readonly duree?: number | null;
  readonly recette?: string | null;
  readonly volume?: number | null;
  readonly equipement?: EquipementAbri | null;
  readonly actif?: boolean | null;
  readonly nature?: NatureObservation | null;
  readonly gravite?: Gravite | null;
  readonly note?: string | null;
}

export type ProblemeDictee =
  | 'espece_inconnue'
  | 'variete_inconnue'
  | 'culture_manquante'
  | 'zone_inconnue'
  | 'zone_manquante'
  | 'planche_inconnue'
  | 'planche_ambigue'
  | 'rangs_sans_planche'
  | 'emplacement_manquant'
  | 'quantite_manquante'
  | 'rangs_est_ouest'
  | 'planches_non_placees'
  | 'trop_peu_de_planches'
  | 'cote_ambigu'
  | 'groupes_chevauches'
  /** T154 : aucune plantation de cette culture n'est en place là. */
  | 'rien_a_arracher'
  | ProblemeDate;

/** T142 : ce qui fait d'une action une plantation pérenne ; ses planches se recomptent à l'écran depuis `groupe`. */
export interface PlantationProposee {
  readonly precisionDate: PrecisionDatePlantation;
  readonly datePlantation: string;
  readonly zoneId: string;
  readonly groupe: GroupePlanches;
}

/** T142 : un groupe de planches dit (« les 3 à droite », « le reste »), et la zone où il se compte. */
export interface GroupeDansZone {
  readonly zoneId: string;
  readonly planches: GroupePlanches;
}

export interface ActionProposee {
  readonly type: TypeAction;
  /** Les mots compris, pour l'écran quand rien ne correspond. */
  readonly dit: { readonly espece: string | null; readonly variete: string | null; readonly zone: string | null; readonly quand?: string | null };
  readonly especeId: string | null;
  readonly varieteId: string | null;
  /** Triés par numéro de planche. */
  readonly emplacementIds: readonly string[];
  /** 'AAAA-MM-JJ'. */
  readonly date: string;
  /** T183b : le jour rendu par l'assistant, quand l'écran en a lu un autre dans la phrase. */
  readonly jourRendu?: string;
  /** Dates à proposer quand la date est à préciser. */
  readonly datesPossibles?: readonly string[];
  readonly quantite: number | null;
  readonly unite: UniteDictee | null;
  readonly tache: string | null;
  /**
   * Temps du verbe ; null : incertain, l'écran demande « C'est fait ? ». Toujours rendu par le serveur
   * (absent seulement des propositions écrites à la main dans les tests du contrat : dites faites).
   */
  readonly temps?: TempsDicte | null;
  readonly semis?: SemisDicte | null;
  readonly problemes: readonly ProblemeDictee[];
  /** T142 : seulement pour une espèce pérenne plantée. */
  readonly plantation?: PlantationProposee;
  /** T142 : le groupe dit pour autre chose qu'une pérenne reconnue ; l'écran le recompte si la culture change. */
  readonly groupe?: GroupeDansZone;
  /** T142 : l'année dite sans jour, quand elle n'a pas pu servir de date (`date_incomprise`). */
  readonly annee?: number;
  /** T142 : les planches que nomme un problème de choix (« pas placées sur le plan »). */
  readonly planchesEnCause?: readonly string[];
  /** T154 : un nombre dit à côté de planches nommées, quand il ne va pas avec elles (« les 3 rangs, 1 et 2 »). Elles font foi, l'écran le dit. */
  readonly nombreDit?: number;
  /** T143d : une mise en place à venir dont la phrase ne dit pas le jour ; l'écran le dit. */
  readonly jourPasDit?: true;
  /** T144 : les plants à placer sur `emplacementIds`, dans l'ordre ; l'écran les répartit et dit ce qui ne rentre pas. */
  readonly plants?: number;
  /** T143b, T143d : toujours pour les gestes d'une saisie ; pour un autre geste, seulement si l'un d'eux est dit (l'écran dit qu'il ne se note pas là). */
  readonly mots?: MotsDits;
  /** T143b, saisies ; T182, récolte : des planches, des rangs ou un groupe sont nommés ; une zone entière, sinon. */
  readonly planchesNommees?: true;
  /** T183b, récolte : les numéros de planches et de rangs rendus par l'assistant, même quand on ne sait pas où ils sont. */
  readonly numerosRendus?: readonly string[];
}

export interface EmplacementDictee {
  readonly id: string;
  readonly zoneId: string;
  readonly code: string;
  /** T142 : un rang ne sert qu'aux plantations pérennes. */
  readonly rang?: boolean;
  /** T142 : place dans le repère de la ferme ; null ou absent : pas placée. */
  readonly surPlan?: SurPlan | null;
  /** T142 : une plantation y est en place. */
  readonly occupee?: boolean;
  /** T154 : espèces et variétés des plantations en terre et pas arrachées. */
  readonly especesEnPlace?: readonly string[];
  readonly varietesEnPlace?: readonly string[];
}

/** `especes` et `varietes` : celles de la ferme avant celles de la bibliothèque commune (homonymes). */
export interface FermeDictee {
  readonly zones: readonly { readonly id: string; readonly nom: string }[];
  readonly emplacements: readonly EmplacementDictee[];
  /** `perenne` (T142) : se plante pour des années, sans itinéraire. */
  readonly especes: readonly { readonly id: string; readonly nom: string; readonly perenne?: boolean }[];
  readonly varietes: readonly { readonly id: string; readonly especeId: string; readonly nom: string }[];
  /** rangsParPlanche null : densité sans rangs (à la volée). */
  readonly itineraires: readonly { readonly especeId: string; readonly varieteId: string | null; readonly rangsParPlanche: number | null }[];
}

export interface ContexteDictee {
  readonly aujourdhui: string;
  /** Identifiant d'une planche ou d'une zone de la ferme, ou null. */
  readonly ici: string | null;
}

/** T143 : les questions de la phrase, absentes quand il n'y en a pas. Le téléphone y répond (@planif/core/outils). */
export interface QuestionsDites {
  readonly questions?: readonly Question[];
  /** Une question n'a pas été comprise : l'écran le dit. */
  readonly incompris?: true;
}

export type ResultatProposition = ({ readonly ok: true; readonly actions: readonly ActionProposee[] } & QuestionsDites) | { readonly ok: false; readonly erreur: 'hors_schema' };

export interface DemandeDictee {
  readonly texte: string;
  readonly aujourdhui: string;
  readonly ici?: string;
  /** T154 : les gestes que ce téléphone sait afficher en plus de ceux de T105. Absent : la version d'avant. */
  readonly gestes?: readonly string[];
}

export type RaisonEchecDictee =
  | 'hors_ligne'
  | 'non_configure'
  | 'trop_de_demandes'
  | 'indisponible'
  | 'trop_lent'
  | 'illisible'
  | 'non_disponible'
  | 'sans_acces'
  | 'texte_trop_long'
  | 'erreur';

export type ResultatDictee = ({ readonly ok: true; readonly actions: readonly ActionProposee[] } & QuestionsDites) | { readonly ok: false; readonly raison: RaisonEchecDictee };

/** Longueur au plus d'une phrase dictée. */
export const TEXTE_DICTE_MAX = 1000;
