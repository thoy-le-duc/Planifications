/** T105 — types de la dictée. Contrat : ./test/contrat.ts ; en plus : le jour dicté et les dates à choisir. */
import type { ProblemeDate, TempsDicte } from './dates.ts';

export type { TempsDicte };

export type TypeAction = 'planter' | 'semer' | 'recolter' | 'fait';
export type SemisDicte = 'place' | 'pepiniere';
export type UniteDictee = 'kg' | 'botte' | 'piece' | 'barquette';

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
  | ProblemeDate;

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
}

/** `especes` et `varietes` : celles de la ferme avant celles de la bibliothèque commune (homonymes). */
export interface FermeDictee {
  readonly zones: readonly { readonly id: string; readonly nom: string }[];
  readonly emplacements: readonly { readonly id: string; readonly zoneId: string; readonly code: string }[];
  readonly especes: readonly { readonly id: string; readonly nom: string }[];
  readonly varietes: readonly { readonly id: string; readonly especeId: string; readonly nom: string }[];
  /** rangsParPlanche null : densité sans rangs (à la volée). */
  readonly itineraires: readonly { readonly especeId: string; readonly varieteId: string | null; readonly rangsParPlanche: number | null }[];
}

export interface ContexteDictee {
  readonly aujourdhui: string;
  /** Identifiant d'une planche ou d'une zone de la ferme, ou null. */
  readonly ici: string | null;
}

export type ResultatProposition = { readonly ok: true; readonly actions: readonly ActionProposee[] } | { readonly ok: false; readonly erreur: 'hors_schema' };

export interface DemandeDictee {
  readonly texte: string;
  readonly aujourdhui: string;
  readonly ici?: string;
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

export type ResultatDictee = { readonly ok: true; readonly actions: readonly ActionProposee[] } | { readonly ok: false; readonly raison: RaisonEchecDictee };

/** Longueur au plus d'une phrase dictée. */
export const TEXTE_DICTE_MAX = 1000;
