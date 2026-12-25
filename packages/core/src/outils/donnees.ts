/**
 * T143 — ce que les outils lisent de la ferme : les mêmes lignes, qu'elles viennent de la base du
 * téléphone ou de Postgres (MCP). Colonnes de la base, dates et JSON en texte, nombres en nombres.
 * Chaque lecteur filtre par la ferme TOUTE lecture et toute jointure ; ce fichier ne lit rien.
 */
import type { DateCalendaire } from '../dates/index.ts';
import { painsParDefaut, type Emplacement, type Id, type Instant, type Occupation, type EtapeRealisee, type OccupantEmplacement, type PlaceOccupee } from '../domaine/index.ts';
import type { SaisieDeCulture } from '../planification/occupations-reelles.ts';
import type { TraitementNote } from './recolte-possible.ts';

export type LigneOutil = Readonly<Record<string, string | number | null | undefined>>;

/** Zones et emplacements non supprimés ; espèces et variétés de la ferme et de la bibliothèque commune (même retirées : elles poussent peut-être encore). */
export interface LignesPlan {
  /** id, nom, zone_parente_id */
  readonly zones: readonly LigneOutil[];
  /** id, zone_id, code, sorte, longueur_m, nombre_pains, actif_du, actif_au */
  readonly emplacements: readonly LigneOutil[];
  /** id, nom */
  readonly especes: readonly LigneOutil[];
  /** id, espece_id, nom */
  readonly varietes: readonly LigneOutil[];
}

/** Occupations non supprimées dont la période (prévue ou réelle) touche [du, au] ; `au` null : sans fin. */
export interface FiltreOccupations {
  /** Null : toute la ferme. */
  readonly emplacementIds: readonly string[] | null;
  readonly du: string;
  readonly au: string | null;
}

export interface FiltrePeriode {
  readonly du: string;
  readonly au: string;
}

/** Les lignes d'Aujourd'hui (`lireJournee`), celles dont le semainier a besoin. */
export interface LignesTaches {
  /** id, statut, parametres, prevu_semis_pepiniere, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, nombre_plants, espece_id, variete_id */
  readonly series: readonly LigneOutil[];
  /** id, nom */
  readonly especes: readonly LigneOutil[];
  readonly varietes: readonly LigneOutil[];
  /** id, plantation_id, debut_recolte_prevu, fin_recolte_prevue, nombre_plants, date_arrachage, espece, variete */
  readonly campagnes: readonly LigneOutil[];
  /** serie_id, plantation_id, emplacement_id, code, zone : emplacements en service aujourd'hui */
  readonly occupations: readonly LigneOutil[];
  /** serie_id, campagne_id, type, etape, date : première date en vigueur de chaque étape ; arrachees : pour un arrachage, les planches de chaque saisie (`listesArrachees`) */
  readonly realises: readonly LigneOutil[];
  /** serie_id, date, categorie, type_intervention, occurrence_visee : en vigueur */
  readonly interventions: readonly LigneOutil[];
}

/** Une base de la ferme. Aucune méthode ne prend de ferme : elle est fixée à la construction. */
export interface LecteurOutils {
  plan(): Promise<LignesPlan>;
  /** id, emplacement_id, serie_id, plantation_id, evenement_id, longueur_m, nombre_places, position_m, prevu_du, prevu_au, reel_du, reel_au, espece_id, variete_id, precision_date, statut_serie */
  occupations(f: FiltreOccupations): Promise<readonly LigneOutil[]>;
  /** id, plantation_id : campagnes non supprimées */
  campagnes(): Promise<readonly LigneOutil[]>;
  /** Parmi ces séries et plantations, celles qui ont une planche quelque part dans la ferme : serie_id, plantation_id */
  culturesPlacees(f: { readonly serieIds: readonly string[]; readonly plantationIds: readonly string[] }): Promise<readonly LigneOutil[]>;
  /**
   * Le journal de ces séries, pour leur période réelle (T157) : réalisés, et au moins les récoltes utiles à
   * `occupationsReelles`, corrections et annulations comprises : id, serie_id, type, etape, date, horodatage,
   * emplacement_ids, remplace_sorte, remplace_evenement_id
   */
  realises(serieIds: readonly string[]): Promise<readonly LigneOutil[]>;
  /** Récoltes de la période, et toutes les corrections et annulations de récoltes : id, date, horodatage, remplace_sorte, remplace_evenement_id, emplacement_ids, quantite, unite, espece_id, variete_id */
  recoltes(f: FiltrePeriode): Promise<readonly LigneOutil[]>;
  /** Traitements depuis `depuis`, et toutes les corrections et annulations de traitements : id, date, horodatage, remplace_sorte, remplace_evenement_id, emplacement_ids, serie_id, campagne_id, produit, autorisee, nom_produit, espece_id, variete_id */
  traitements(depuis: string): Promise<readonly LigneOutil[]>;
  taches(): Promise<LignesTaches>;
}

export const texte = (v: LigneOutil[string]): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
export const texteOuNul = (v: LigneOutil[string]): string | null => (v === null || v === undefined || v === '' ? null : texte(v));
export const nombreOuNul = (v: LigneOutil[string]): number | null => (typeof v === 'number' ? v : null);

export function listeTextes(v: LigneOutil[string]): readonly string[] {
  if (typeof v !== 'string') return [];
  try {
    const l: unknown = JSON.parse(v);
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function emplacementDeLigne(l: LigneOutil): Emplacement {
  const longueurM = nombreOuNul(l.longueur_m) ?? Number.NaN;
  const commun = {
    id: texte(l.id) as Id<'Emplacement'>,
    fermeId: '' as Id<'Ferme'>,
    supprimeLe: null,
    zoneId: texte(l.zone_id) as Id<'Zone'>,
    code: texte(l.code),
    longueurM,
    largeurM: null,
    actifDu: texte(l.actif_du) as DateCalendaire,
    actifAu: texteOuNul(l.actif_au) as DateCalendaire | null,
    remplace: [],
    placementXM: null,
    placementYM: null,
    orientationDeg: null,
  };
  if (l.sorte === 'gouttiere') return { ...commun, sorte: 'gouttiere', nombrePains: nombreOuNul(l.nombre_pains) ?? painsParDefaut(longueurM), nombrePlaces: null };
  return { ...commun, sorte: l.sorte === 'rang' ? 'rang' : 'planche' };
}

/** Une occupation et ce qui y pousse ; `especeId` null : une bâche, ou une culture illisible. */
export interface OccupationNotee {
  readonly occupation: Occupation;
  readonly especeId: string | null;
  readonly varieteId: string | null;
  readonly statutSerie: string | null;
}

/** La place telle que notée : des mètres sur une gouttière (avant T152) restent des mètres, et rien n'y est dit libre. */
function placeDe(l: LigneOutil, gouttiere: boolean): PlaceOccupee {
  const metres = nombreOuNul(l.longueur_m);
  const places = nombreOuNul(l.nombre_places);
  if (gouttiere ? places !== null : metres === null && places !== null) return { unite: 'places', nombrePlaces: places ?? Number.NaN };
  return { unite: 'longueur', longueurM: metres ?? Number.NaN };
}

export function occupationDeLigne(l: LigneOutil, emplacement: Emplacement): OccupationNotee {
  const serieId = texteOuNul(l.serie_id);
  const plantationId = texteOuNul(l.plantation_id);
  const occupant: OccupantEmplacement =
    serieId !== null
      ? { sorte: 'serie', serieId: serieId as Id<'Serie'> }
      : plantationId !== null
        ? { sorte: 'plantation', plantationId: plantationId as Id<'Plantation'> }
        : { sorte: 'couverture', evenementId: texte(l.evenement_id) as Id<'Evenement'> };
  const reelDu = texteOuNul(l.reel_du);
  return {
    occupation: {
      id: texte(l.id) as Id<'Occupation'>,
      fermeId: '' as Id<'Ferme'>,
      supprimeLe: null as Instant | null,
      emplacementId: emplacement.id,
      occupant,
      place: placeDe(l, emplacement.sorte === 'gouttiere'),
      positionM: nombreOuNul(l.position_m),
      prevuDu: texte(l.prevu_du) as DateCalendaire,
      prevuAu: texte(l.prevu_au) as DateCalendaire,
      reel: reelDu === null ? null : { du: reelDu as DateCalendaire, au: texteOuNul(l.reel_au) as DateCalendaire | null },
      ...(l.precision_date === 'annee' ? { anneeSeule: true as const } : {}),
    },
    especeId: texteOuNul(l.espece_id),
    varieteId: texteOuNul(l.variete_id),
    statutSerie: texteOuNul(l.statut_serie),
  };
}

/** Place d'une ligne du journal dans sa chaîne de corrections et d'annulations. */
export function maillonDeLigne(l: LigneOutil): Pick<TraitementNote, 'id' | 'date' | 'horodatage' | 'remplaceSorte' | 'remplaceEvenementId'> {
  const sorte = l.remplace_sorte;
  return {
    id: texte(l.id),
    date: texte(l.date),
    horodatage: texte(l.horodatage),
    remplaceSorte: sorte === 'correction' || sorte === 'annulation' ? sorte : null,
    remplaceEvenementId: texteOuNul(l.remplace_evenement_id),
  };
}

/** La ferme n'est pas dite : le lecteur n'a lu que la sienne, comme pour `occupationDeLigne`. */
export const saisieDeLigne = (l: LigneOutil): SaisieDeCulture => ({
  ...maillonDeLigne(l),
  fermeId: '',
  serieId: texte(l.serie_id),
  type: l.type === 'recolte' ? 'recolte' : 'realise',
  etape: texteOuNul(l.etape) as EtapeRealisee | null,
  emplacementIds: listeTextes(l.emplacement_ids),
});

export const traitementNote = (l: LigneOutil): TraitementNote => ({
  ...maillonDeLigne(l),
  emplacementIds: listeTextes(l.emplacement_ids),
  produitPhytoId: texteOuNul(l.produit)?.toLowerCase() ?? null,
  recolteAutoriseeLe: texteOuNul(l.autorisee),
  cultureId: texteOuNul(l.serie_id) ?? texteOuNul(l.campagne_id),
});
