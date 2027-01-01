/**
 * T105 — ce qu'une ligne dictée veut dire dans CETTE base : le texte montré, ce qui manque, ce qui
 * prévient, et les écritures exactes de « Valider ». Pur : aucune lecture, aucune écriture. Les dates,
 * conflits, rotations et besoins viennent du cœur par ../serie/calculs.ts ; les tâches, du semainier.
 *
 * Rien n'est noté « fait » sans certitude : il faut que la phrase le dise (temps passé) ou que
 * l'utilisateur réponde « C'est fait ». À venir : la série entre au plan, c'est tout.
 */
import { debutCertain, ecartEnJours, periodeOccupation, type DateCalendaire, type EtapeRealisee, type Id, type Occupation, type QuantiteNotee, type UniteRecolte } from '@planif/core';
import { noterPlants, type ManqueDensite } from '@planif/core/remplissage';
import { designes, estSaisie, lundiApres, repartir, sorteGroupe, type ActionProposee, type ProblemeDictee } from '@planif/core/dictee';
import { dateEnClair, libellePlantee, type GroupePlanches, type PrecisionDatePlantation } from '@planif/core/plantation';
import { capitale, nomCulture, noteMalgreAlerte, quantiteAvecUnite, type Culture, type CultureRecoltee, type TacheJour } from '../aujourdhui/calculs.ts';
import { alerteRecolte } from '../aujourdhui/dar.ts';
import type { Juger, QuestionPosee } from '../aujourdhui/quantite.ts';
import {
  calculer,
  comparerNoms,
  enContenants,
  itinerairePropose,
  itinerairesDe,
  libelleCulture,
  lireLongueur,
  modeDe,
  objetJson,
  planchesParId,
  semaineDe,
  type Calcul,
  type ChoixCulture,
  type ItineraireLu,
  type OccupationLue,
  type PlancheLue,
} from '../serie/calculs.ts';
import type { TraitementsDar } from '../aujourdhui/dar.ts';
import { comptePlanches, conflitsPlantation, lieuPlantation, nonPlacees, phraseNonPlacees, plantationAEcrire, type PlantationAEcrire } from '../plantation/calculs.ts';
import type { PlancheAPlanter, PlantationEnTerre } from '../plantation/donnees.ts';
import type { DemandeArrachage } from '../plantation/ecritures.ts';
import { densiteManquante, manquantsEnClair, plantsANoter, plantsEnClair, type DensiteSaisie, type RemplissageCalcule } from '../serie/remplissage.ts';
import type { TexteDensite } from '../serie/ApercuRemplissage.tsx';
import type { SerieAEcrire } from '../serie/ecritures.ts';
import type { DonneesDictee, SerieAuPlan } from './lecture.ts';
import { analyserTraitement, avecTraitementsDictes, dosesDe, recoltePermise, traitementDe, type AnalyseTraitement, type DoseLue, type Repartitions, type TraitementLigne, type TraitementMontre } from './traitement.ts';
import { deLaCulture, enTerre, estArrachage, planchesAArracher, toucher, travailDArrachage, type EnTerre } from './arrachage.ts';
import { annoncesPlantation, zoneEntiere, type MiseEnPlaceLigne } from './plantation-ligne.ts';
import { convient, especePerenne, memeEspece, porteusesDe, recoltables, recolteDe, type PlancheArrachee, type Recoltable, type RecolteLigne } from './recolte.ts';
import { analyserTerrain, detailTravail, libelleTache, ressemble, terrainDe, TRAVAUX_CONNUS, type TerrainLigne, type TerrainMontre } from './terrain.ts';
import type { SaisieEvenement } from '@planif/sync';
import type { SaisieDuTraitement } from '../aujourdhui/traitement/donnees.ts';
import type { EtatCatalogue } from '../aujourdhui/traitement/regles.ts';

export type ProblemeLigne = ProblemeDictee | 'quantite_a_choisir' | 'avant_plantation' | 'itineraire_manquant' | 'saison_manquante' | 'culture_introuvable' | 'culture_a_choisir' | 'travail_introuvable' | 'recolte_interdite' | 'quantite_etonnante' | 'fait_a_preciser' | 'pas_encore_fait' | 'semis_a_preciser' | 'serie_prevue' | 'deja_dit' | 'densite_manquante' | 'plants_a_repartir' | 'plants_a_choisir' | 'plants_illisibles' | 'plants_sans_place' | 'aucune_place' | ProblemeTraitement | ProblemeTerrain;
/** T143d : ce qui manque à une saisie de terrain. 'etat_depasse' : l'équipement a changé d'état depuis. */
export type ProblemeTerrain = 'vanne_manquante' | 'vanne_inconnue' | 'duree_manquante' | 'recette_a_choisir' | 'volume_manquant' | 'equipement_manquant' | 'etat_manquant' | 'etat_depasse' | 'nature_manquante';
/** T143b : ce qui manque à un traitement dicté ; demandé, jamais deviné. */
export type ProblemeTraitement = 'produit_manquant' | 'produit_inconnu' | 'produit_a_choisir' | 'dose_manquante' | 'repartition_a_choisir' | 'unite_manquante' | 'surface_manquante' | 'cible_manquante' | 'dar_manquant' | 'culture_a_confirmer' | 'cultures_en_lecture';
export type ModeSemis = 'semis_direct' | 'plant_maison';
/** 'recolte_bloquee' (T143b) : une récolte prévue au plan devient interdite. */
export type Alerte = 'conflit' | 'rotation' | 'deja_fait' | 'deja_prevu' | 'recolte_bloquee';

/** Une ligne de la proposition, telle que corrigée à l'écran. */
export interface Ligne {
  readonly cle: number;
  readonly action: ActionProposee;
  readonly especeId: string | null;
  readonly varieteId: string | null;
  readonly emplacementIds: readonly string[];
  readonly date: string;
  readonly quantite: number | null;
  readonly unite: UniteRecolte | null;
  /** Ce qui reste à corriger de ce que le serveur a signalé. */
  readonly aCorriger: readonly ProblemeDictee[];
  /** Culture récoltée, traitée (T143b) ou travail fait, choisi dans la liste. */
  readonly cible: string | null;
  readonly itineraireId: string | null;
  /** « Récoltée quand même » : l'alerte acceptée, telle que lue. Une autre culture, un autre jour ou un traitement de plus la redemandent. */
  readonly recolteAcceptee: string | null;
  /** T162 : « Oui, c'est ça » déjà répondus (`EtonnementLigne.acceptation` : culture, jour, quantité, unité) ; le reste se demande. */
  readonly quantitesVues: readonly string[];
  /** Réponse à « C'est fait ? » ; null tant qu'elle n'est pas donnée. */
  readonly reponse: 'fait' | 'pas_encore' | null;
  /** Semis en place ou en pépinière : dit, ou choisi. */
  readonly semis: ModeSemis | null;
  /** Une série sans variété est prévue là, la phrase en donne une : noter celle-là (vrai) ou en créer une autre. */
  readonly seriePrevue: boolean | null;
  /** T142 : précision de `date` pour une plantation pérenne (année seule ou jour). */
  readonly precisionDate: PrecisionDatePlantation;
  /** T142 : le groupe de planches demandé, dans sa zone ; null : `emplacementIds` tels quels. */
  readonly groupe: { readonly zoneId: string; readonly planches: GroupePlanches } | null;
  /** T142 : planches que nomme un problème de choix. */
  readonly planchesEnCause: readonly string[];
  /** T142 : l'année dite sans jour. Une pérenne s'en contente ; pour le reste, le jour est demandé. */
  readonly anneeDite: number | null;
  /** T144 : les plants à répartir sur `emplacementIds`, dans l'ordre ; null : les planches entières. */
  readonly plants: number | null;
  /** T144 : ce que l'itinéraire ne dit pas, tapé (rangs, écartement). */
  readonly densite: TexteDensite;
  /** T144 : « Planter quand même », pour ce nombre de plants sans place ; un autre nombre se redemande. */
  readonly manquantsAcceptes: number | null;
  /** T144 : une partie des planches dites a déjà sa série : les plants vont-ils sur les autres ? null : à dire. */
  readonly plantsAilleurs: boolean | null;
  /** T143b : seulement pour 'traiter'. */
  readonly traitement: TraitementLigne | null;
  /** T143d : les autres saisies, et un travail que le plan ne prévoit pas. */
  readonly terrain: TerrainLigne | null;
  /** T182 : où se cherche la culture récoltée ; seulement pour 'recolter'. */
  readonly recolte: RecolteLigne | null;
  /** T183 : l'arrachage est prouvé par la phrase, ou se touche à la main ; `texte` : ce que la fiche demande. */
  /** T183c : ce que la phrase dit d'une plantation ou d'un semis ; absent : rien à en lire. */
  readonly miseEnPlace?: MiseEnPlaceLigne;
  readonly arrachage?: { readonly prouve: boolean; /** Chaque mot de sa partie de phrase a son sens. */ readonly compris: boolean; readonly texte: string };
}

export const ligneDe = (action: ActionProposee, cle: number): Ligne => ({
  cle,
  action,
  especeId: action.especeId,
  varieteId: action.varieteId,
  emplacementIds: action.emplacementIds,
  date: action.date,
  quantite: action.quantite,
  unite: action.unite,
  // Culture pas comprise : elle d'abord. Le jour ne sera demandé que si ce n'est pas une pérenne (`daterSelonCulture`).
  aCorriger: action.type === 'planter' && action.especeId === null && action.annee !== undefined ? action.problemes.filter((p) => p !== 'date_incomprise') : action.problemes,
  cible: null,
  itineraireId: null,
  recolteAcceptee: null,
  quantitesVues: [],
  reponse: null,
  semis: action.semis == null ? null : action.semis === 'place' ? 'semis_direct' : 'plant_maison',
  seriePrevue: null,
  precisionDate: action.plantation?.precisionDate ?? 'jour',
  // T143b : les planches d'un traitement sont celles de la culture en place ; elles ne se recomptent pas ici.
  groupe: estSaisie(action.type) ? null : action.plantation === undefined ? (action.groupe ?? null) : { zoneId: action.plantation.zoneId, planches: action.plantation.groupe },
  planchesEnCause: action.planchesEnCause ?? [],
  anneeDite: action.plantation?.precisionDate === 'annee' ? Number(action.plantation.datePlantation.slice(0, 4)) : (action.annee ?? null),
  plants: action.plants ?? null,
  densite: {},
  manquantsAcceptes: null,
  plantsAilleurs: null,
  traitement: traitementDe(action),
  terrain: terrainDe(action),
  recolte: recolteDe(action),
});

/** T142 : une espèce pérenne plantée est une plantation, pas une série. */
export const estPlantation = ({ bib }: DonneesDictee, l: Ligne): boolean => l.action.type === 'planter' && bib.especes.some((e) => e.id === l.especeId && e.perenne === true);

/** Culture pas comprise : une pérenne, peut-être ; ses planches sont cherchées aussi parmi les rangs. */
const peutEtrePerenne = (d: DonneesDictee, l: Ligne): boolean => estPlantation(d, l) || (l.action.type === 'planter' && l.especeId === null);

/** T182 : une pérenne se récolte aussi sur ses rangs. */
const recoltePerenne = (d: DonneesDictee, l: Ligne): boolean => l.action.type === 'recolter' && especePerenne(d, l.especeId);

/** Où une ligne peut se faire : planches et gouttières, et les rangs pour une pérenne ; arracher (T154) : là où la culture est en terre. */
export const planchesPossibles = (d: DonneesDictee, l: Ligne): readonly PlancheLue[] => (peutEtrePerenne(d, l) || recoltePerenne(d, l) || (l.recolte !== null && l.especeId === null) ? d.plantables.planches : d.bib.planches).filter((p) => p.proposee);

/** Les cases à montrer : pour une pérenne récoltée, là où elle est ce jour-là, et ce qui est coché. */
export function planchesACocher(d: DonneesDictee, l: Ligne, aujourdhui: string): readonly PlancheLue[] {
  if (estArrachage(l)) {
    const la = planchesAArracher(d, l, aujourdhui);
    return d.plantables.planches.filter((p) => la.has(p.id) || l.emplacementIds.includes(p.id));
  }
  const possibles = planchesPossibles(d, l);
  if (!recoltePerenne(d, l)) return possibles;
  const siennes = porteusesDe(d, l, aujourdhui) ?? new Set<string>();
  return siennes.size === 0 ? possibles : possibles.filter((p) => siennes.has(p.id) || l.emplacementIds.includes(p.id));
}

/** Réponses à la question des rangs est-ouest, par zone. */
export type DroiteVers = ReadonlyMap<string, 'nord' | 'sud'>;

/** T182 : le jour de la récolte compte (« hier », un rang arraché ce matin était encore là). */
function porteusesDuGroupe(d: DonneesDictee, l: Ligne, aujourdhui: string): { readonly porteuses?: readonly string[] } {
  const porteuses = recoltePerenne(d, l) ? porteusesDe(d, l, aujourdhui) : undefined;
  return porteuses === undefined ? {} : { porteuses: [...porteuses] };
}

/** Les groupes des récoltes de pérennes, recomptés une fois leur jour lu ; les autres lignes intactes. */
export function recompterRecoltes(d: DonneesDictee, lignes: readonly Ligne[], droiteVers: DroiteVers, aujourdhui: string): readonly Ligne[] {
  if (!lignes.some((l) => l.groupe !== null && recoltePerenne(d, l))) return lignes;
  const recomptees = recompter(d, lignes, droiteVers, aujourdhui);
  return lignes.map((l, i) => (recoltePerenne(d, l) ? (recomptees[i] ?? l) : l));
}

/**
 * T142 — les planches de chaque ligne recomptées depuis leurs groupes : culture choisie, après « Inverser », la
 * réponse à la question est-ouest ou des planches cochées, « le reste » suit. Même calcul que le serveur.
 */
export function recompter(d: DonneesDictee, lignes: readonly Ligne[], droiteVers: DroiteVers, aujourdhui: string): readonly Ligne[] {
  const avecGroupe = lignes.flatMap((l) => (l.groupe === null ? [] : [{ l, zoneId: l.groupe.zoneId, groupe: l.groupe.planches, sorte: sorteGroupe(l.action.type, l.especeId, estPlantation(d, l) || recoltePerenne(d, l)), arrachee: { especeId: l.especeId, varieteId: l.varieteId }, ...porteusesDuGroupe(d, l, aujourdhui) }]));
  const vides = avecGroupe.filter(({ groupe: g }) => g.sorte === 'liste' && g.ids.length === 0);
  const comptes = avecGroupe.filter((x) => !vides.includes(x));
  const citees = lignes.filter((l) => !avecGroupe.some((x) => x.l === l)).flatMap((l) => l.emplacementIds);
  const parties = repartir(comptes, d.plantables.planches, { citees, incertaines: new Set(vides.map((x) => x.zoneId)), droiteVers });
  return lignes.map((l) => {
    const partie = parties[comptes.findIndex((x) => x.l === l)];
    if (partie === undefined) return l;
    const autres = l.aCorriger.filter((p) => !PROBLEMES_LIEU.has(p));
    return { ...l, emplacementIds: partie.emplacementIds, aCorriger: partie.probleme === null ? autres : [...autres, partie.probleme], planchesEnCause: partie.enCause };
  });
}

/** Droite devient gauche, et inversement, dans cette zone. */
export function inverserCotes(d: DonneesDictee, lignes: readonly Ligne[], zoneId: string, droiteVers: DroiteVers, aujourdhui: string): readonly Ligne[] {
  const inverses = lignes.map((l): Ligne => {
    const g = l.groupe?.planches;
    return l.groupe?.zoneId !== zoneId || g?.sorte !== 'cote' ? l : { ...l, groupe: { zoneId, planches: { ...g, cote: g.cote === 'droite' ? 'gauche' : 'droite' } } };
  });
  return recompter(d, inverses, droiteVers, aujourdhui);
}

/** L'année dite suit la culture : une pérenne s'en contente, une série ou une récolte demande le jour. */
function daterSelonCulture(d: DonneesDictee, l: Ligne): Ligne {
  if (l.anneeDite === null) return l;
  const autres = l.aCorriger.filter((p) => !PROBLEMES_DATE.has(p));
  if (estPlantation(d, l)) return { ...l, date: `${String(l.anneeDite)}-01-01`, precisionDate: 'annee', aCorriger: autres };
  return { ...l, precisionDate: 'jour', aCorriger: [...autres, 'date_incomprise'] };
}

/**
 * Une ligne corrigée. Planches cochées à la main : la plantation devient une liste ; culture changée : le
 * groupe et l'année dits se relisent pour elle. « Le reste » de la zone suit.
 */
export function cocher(d: DonneesDictee, lignes: readonly Ligne[], cle: number, change: Partial<Ligne>, droiteVers: DroiteVers, aujourdhui: string): readonly Ligne[] {
  const changees = lignes.map((l): Ligne => {
    if (l.cle !== cle) return l;
    // Un jour choisi remplace l'année dite.
    const suite: Ligne = { ...l, ...change, ...(change.date === undefined ? {} : { precisionDate: change.precisionDate ?? 'jour', anneeDite: change.precisionDate === 'annee' ? Number(change.date.slice(0, 4)) : null }) };
    if (change.especeId !== undefined) return daterSelonCulture(d, suite);
    if (change.emplacementIds === undefined) return suite;
    // T182 : des planches cochées, ou plus aucune : ce n'est plus « toute la culture ».
    const recolte = suite.recolte === null ? null : { ...suite.recolte, lieu: 'planches' as const };
    if (!peutEtrePerenne(d, suite)) return { ...toucher(d, suite, aujourdhui), recolte, planchesEnCause: [], groupe: null };
    const zoneId = d.plantables.planches.find((p) => p.id === suite.emplacementIds[0])?.zoneId;
    return { ...suite, planchesEnCause: [], groupe: zoneId === undefined ? null : { zoneId, planches: { sorte: 'liste', ids: suite.emplacementIds } } };
  });
  // Arracher (T154) : « les 7 de gauche » se compte parmi les planches de cette variété.
  const varieteArrachee = change.varieteId !== undefined && lignes.some((l) => l.cle === cle && l.action.type === 'arracher');
  if (change.emplacementIds !== undefined || change.especeId !== undefined || varieteArrachee) return recompter(d, changees, droiteVers, aujourdhui);
  return change.date === undefined ? changees : recompterRecoltes(d, changees, droiteVers, aujourdhui);
}

export type Ecriture =
  | { readonly sorte: 'serie'; readonly serie: Omit<SerieAEcrire, 'rotationAcceptee'>; readonly rotation: { readonly famille: string; readonly delaiAns: number } | null; readonly culture: Omit<Culture, 'cible' | 'cibleId'>; readonly etape: EtapeRealisee | null }
  | { readonly sorte: 'plantation'; readonly plantation: PlantationAEcrire }
  /** T154 : une demande par plantation touchée. */
  | { readonly sorte: 'arrachage'; readonly arrachages: readonly DemandeArrachage[] }
  | { readonly sorte: 'fait'; readonly culture: Culture; readonly etape: EtapeRealisee }
  | { readonly sorte: 'recolte'; readonly culture: CultureRecoltee; readonly quantite: number; readonly unite: UniteRecolte; readonly note: string | null }
  | { readonly sorte: 'travail'; readonly tache: TacheJour }
  /** T143b ; `jour` : aujourd'hui, le registre refuse une date à venir. */
  | { readonly sorte: 'traitement'; readonly saisie: SaisieDuTraitement; readonly jour: string }
  /** T143d : l'événement du formulaire, source 'voix'. */
  | { readonly sorte: 'terrain'; readonly saisie: SaisieEvenement };

export interface Choix {
  readonly cle: string;
  readonly libelle: string;
}

/** T162 : de quoi lire la référence d'une quantité (`lireQuantite`). */
export interface ReferenceDemandee {
  readonly cle: string;
  readonly culture: CultureRecoltee;
  readonly date: string;
}

export interface EtonnementLigne extends QuestionPosee {
  readonly acceptation: string;
}

export interface Analyse {
  readonly titre: string;
  /** « planté le 22/12 », « à semer le 12/04 (S15) », « désherbage fait le 22/12 ». */
  readonly quand: string;
  readonly lieu: string;
  /** T142 : « 2019 » ou 'AAAA-MM-JJ' pour une plantation pérenne ; null sinon. */
  readonly plantation: string | null;
  readonly problemes: readonly ProblemeLigne[];
  readonly alertes: readonly Alerte[];
  /** T183 : toute une culture s'arrache : « Toute la plantation : 8 rangs. », en évidence avant « Valider ». */
  readonly annonce?: string | undefined;
  /** Ce que les alertes disent, une phrase chacune. */
  readonly messages: readonly string[];
  /** Conflit de place : lundi de la première semaine libre ; jamais choisi à la place de l'utilisateur. */
  readonly semaineLibre: string | null;
  readonly itineraires: readonly ItineraireLu[];
  readonly itineraireId: string | null;
  /** Modes de semis que les itinéraires de la culture permettent. */
  readonly modesSemis: readonly ModeSemis[];
  readonly cibles: readonly Choix[];
  /** Ce que « Valider » écrira ; [] si rien n'est à écrire. */
  readonly ecritures: readonly Ecriture[];
  /** T182 : les planches d'une récolte de pérenne, telles qu'elles s'écriront. */
  readonly planches?: readonly string[] | undefined;
  /** L'alerte d'une récolte sous délai, à accepter telle quelle. */
  readonly interdite?: string | undefined;
  /** T162 : la culture d'une ligne de récolte, à lire pour juger sa quantité. */
  readonly recolte?: ReferenceDemandee;
  /** T162 : la quantité étonne ; « Oui, c'est ça » tant qu'elle n'est pas acceptée. */
  readonly etonnement?: EtonnementLigne | undefined;
  /** T143b : les champs d'un traitement. */
  readonly traitement?: TraitementMontre;
  /** T143d : les champs d'une saisie de terrain. */
  readonly terrain?: TerrainMontre;
  /** T144 : les plants dits, planche par planche. */
  readonly remplissage?: RemplissageCalcule | undefined;
  /** T144 : ce que l'itinéraire ne dit pas pour les compter. */
  readonly manqueDensite?: readonly ManqueDensite[] | undefined;
  /** T144 : la question « où vont les plants ? ». */
  readonly aRepartir?: ARepartir | undefined;
}

/** Planches dites qui ont déjà leur série, et les autres ; codes en clair. */
export interface ARepartir {
  readonly couvertes: string;
  readonly autres: string;
  readonly plants: string;
}

const ecart = (a: string, b: string): number => ecartEnJours(a as DateCalendaire, b as DateCalendaire);
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
/** « jeu. 17/12 ». */
export const jourDeSemaine = (d: string): string => `${JOURS[new Date(`${d}T00:00:00Z`).getUTCDay()] ?? ''} ${jourMois(d)}`;

/** Ce qu'on sait du geste : fait, à venir, ou à demander. */
type Etat = 'fait' | 'a_venir' | 'a_dire';

function etatDe(l: Ligne, aujourdhui: string): Etat {
  const enPlace = l.action.type === 'planter' || l.action.type === 'semer';
  // Un jour à venir : au plan, jamais fait (une récolte à venir est refusée plus loin).
  if (enPlace && l.date > aujourdhui) return 'a_venir';
  if (l.reponse !== null) return l.reponse === 'fait' ? 'fait' : 'a_venir';
  if (l.action.temps === 'passe' || l.action.temps === undefined) return 'fait';
  // Prévu pour un jour déjà passé (phrase envoyée plus tard) : c'est peut-être fait.
  return enPlace && l.action.temps === 'futur' && l.date === aujourdhui ? 'a_venir' : 'a_dire';
}

/** « 22/12 ». */
export const jourMois = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Une mise en place prévue vaut pour une date dictée à moins de huit semaines ; au-delà, c'est une autre série. */
const ECART_PREVU_MAX = 56;
/** Une étape déjà notée à moins d'une semaine : la même, redite. */
const ECART_REDITE_MAX = 7;

const uniques = <T>(l: readonly T[]): T[] => [...new Set(l)];

/** « E1 : P1, P2 · Tunnel 2 : T2-P01 ». */
export function lieuEnClair(planches: readonly Pick<PlancheLue, 'code' | 'nomZone'>[]): string {
  return uniques(planches.map((p) => p.nomZone))
    .map((z) => {
      const codes = planches.filter((p) => p.nomZone === z).map((p) => p.code);
      return `${z} · planche${codes.length > 1 ? 's' : ''} ${codes.join(', ')}`;
    })
    .join(' + ');
}

const LIEUX_SEMIS: Readonly<Record<ModeSemis, string>> = { semis_direct: ' en place', plant_maison: ' en pépinière' };

/** Codes des planches d'une ligne : « P3, P4 ». */
export const lieuCourt = ({ plantables }: DonneesDictee, l: Ligne, a?: Analyse): string => plantables.planches.filter((p) => (a?.planches ?? l.emplacementIds).includes(p.id)).map((p) => p.code).join(', ');

const VERBES_TERRAIN = { irriguer: 'arrosé', fertiliser: 'apporté', abri: 'noté', observer: 'vu' } as const;

function quandEnClair(l: Ligne, aujourdhui: string, etat: Etat, semis: ModeSemis | true | null): string {
  if (l.anneeDite !== null) return `en ${String(l.anneeDite)}`;
  const jour = l.date === aujourdhui ? `aujourd’hui, ${jourDeSemaine(l.date)}` : `le ${jourDeSemaine(l.date)}`;
  const annee = l.date.slice(0, 4) === aujourdhui.slice(0, 4) ? '' : `/${l.date.slice(0, 4)}`;
  const futur = l.date > aujourdhui;
  const semaine = futur ? ` (S${semaineDe(l.date).slice(6)})` : '';
  if (etat === 'a_dire') return `${jour}${annee}${semaine}`;
  const venir = etat === 'a_venir';
  const lieu = semis === null || semis === true ? '' : LIEUX_SEMIS[semis];
  const verbe =
    l.terrain !== null && l.action.type !== 'fait' ? (venir ? 'pas encore fait,' : VERBES_TERRAIN[l.action.type as 'irriguer']) : l.action.type === 'traiter' ? (venir ? 'à traiter' : 'traité') : estArrachage(l) ? (venir ? 'à arracher' : 'arraché') : l.action.type === 'recolter' ? (venir ? 'à récolter' : 'récolté') : l.action.type === 'fait' ? (venir ? 'à faire' : 'fait') : `${semis === null ? (venir ? 'à planter' : 'planté') : venir ? 'à semer' : 'semé'}${lieu}`;
  return `${verbe} ${jour}${annee}${semaine}`;
}

/** Étape que la ligne note faite sur une série de ce mode ; null si elle n'en a pas (semer un plant acheté). */
function etapeDe(type: ActionProposee['type'], mode: SerieAuPlan['mode']): EtapeRealisee | null {
  if (mode === null) return null;
  if (mode === 'semis_direct') return 'semis_direct';
  if (type === 'planter') return 'plantation';
  return mode === 'plant_maison' ? 'semis_pepiniere' : null;
}

export interface ContexteAnalyse {
  readonly d: DonneesDictee;
  readonly aujourdhui: string;
  /** T143b : le catalogue e-phy, s'il est lu, et les réponses à « au total ou pour chaque culture ? ». */
  readonly ephy?: EtatCatalogue;
  readonly repartitions?: Repartitions;
  /** T162 : les références lues, par `ReferenceDemandee.cle` ; absente : pas de question. */
  readonly quantites?: ReadonlyMap<string, Juger> | undefined;
  /** T162 : quantités que les lignes précédentes noteront déjà, par culture (posé par `analyserTout`). */
  readonly dites?: ReadonlyMap<string, readonly QuantiteNotee[]>;
  /** T182 : les planches que la même phrase arrache (posé par `analyserTout`). */
  readonly arrachees?: readonly PlancheArrachee[];
}

/** Après toute date : une plantation pérenne ne libère pas sa planche. */
const SANS_FIN = '9999-12-31';

/** Ce qu'une ligne précédente de la même proposition occupera déjà. */
interface Reservation {
  readonly emplacementId: string;
  readonly du: string;
  readonly au: string;
  /** T144 : la place exacte, pour planter à la suite. */
  readonly occupation: OccupationLue;
}

/** Une occupation pas encore écrite, telle que le cœur la lit. */
function occupationAVenir(p: PlancheLue, place: Occupation['place'], positionM: number | null, du: string, au: string): OccupationLue {
  const occupation: Occupation = {
    id: `dictee-${p.id}-${String(positionM)}` as Id<'Occupation'>,
    fermeId: p.emplacement.fermeId,
    supprimeLe: null,
    emplacementId: p.emplacement.id,
    occupant: { sorte: 'serie', serieId: 'dictee' as Id<'Serie'> },
    place,
    positionM,
    prevuDu: du as DateCalendaire,
    prevuAu: au as DateCalendaire,
    reel: null,
  };
  return { occupation, serieId: null, libelle: 'Une autre ligne de cette dictée' };
}

interface Partie {
  readonly problemes: readonly ProblemeLigne[];
  readonly alertes?: readonly Alerte[];
  readonly messages?: readonly string[];
  readonly semaineLibre?: string | null;
  readonly itineraires?: readonly ItineraireLu[];
  readonly itineraireId?: string | null;
  readonly cibles?: readonly Choix[];
  readonly ecritures: readonly Ecriture[];
  readonly titre?: string;
  readonly recolte?: ReferenceDemandee;
  readonly etonnement?: EtonnementLigne | undefined;
  /** T182 : une pérenne, là où elle se récolte ; [] tant qu'elle est à choisir. */
  readonly perenne?: Recoltable['emplacements'] | undefined;
  readonly interdite?: string | undefined;
  /** Semis : son mode, ou `true` tant qu'il n'est pas choisi ; null pour une plantation. */
  readonly semis?: ModeSemis | true | null;
  readonly modesSemis?: readonly ModeSemis[];
  readonly remplissage?: RemplissageCalcule | undefined;
  readonly manqueDensite?: readonly ManqueDensite[] | undefined;
  readonly aRepartir?: ARepartir | undefined;
}

function choixCulture({ bib }: DonneesDictee, l: Ligne): ChoixCulture | null {
  const e = bib.especes.find((x) => x.id === l.especeId);
  if (e === undefined) return null;
  const v = bib.varietes.find((x) => x.id === l.varieteId && x.especeId === e.id);
  return { especeId: e.id, varieteId: v?.id ?? null, nomEspece: e.nom, nomVariete: v?.nom ?? null };
}

// ── Planter, semer ───────────────────────────────────────────────────────────────────────────

/** Itinéraires de la culture qui conviennent au geste : semer n'accepte pas un plant acheté ; planter préfère un plant. */
function itinerairesPour(d: DonneesDictee, type: ActionProposee['type'], c: ChoixCulture, planches: readonly PlancheLue[]): ItineraireLu[] {
  const gouttieres = planches.some((p) => p.sorte === 'gouttiere');
  const mode = (i: ItineraireLu) => modeDe(objetJson(i.parametresTexte));
  const tous = itinerairesDe(d.bib, c).filter((i) => mode(i) !== null && !(type === 'semer' && mode(i) === 'plant_achete'));
  const surPlace = tous.filter((i) => enContenants(objetJson(i.parametresTexte)) === gouttieres);
  const possibles = surPlace.length > 0 ? surPlace : tous;
  const plants = type === 'planter' ? possibles.filter((i) => mode(i) !== 'semis_direct') : possibles;
  return plants.length > 0 ? plants : possibles;
}

function mettreEnPlace({ d }: ContexteAnalyse, l: Ligne, planches: readonly PlancheLue[], reservees: readonly Reservation[], etat: Etat): Partie {
  const { bib } = d;
  const culture = choixCulture(d, l);
  const semer = l.action.type === 'semer';
  const semis: ModeSemis | true | null = semer ? (l.semis ?? true) : null;
  if (culture === null || planches.length === 0 || etat === 'a_dire') return { problemes: [], ecritures: [], semis };
  const futur = etat === 'a_venir';
  const dites = new Set(planches.map((p) => p.id));

  // Séries du plan de la même culture, les plus proches d'abord. Pas encore faite : entièrement sur les
  // planches dites, sinon elle serait notée faite là où rien n'a été dit. Déjà faite : une partie suffit.
  const auPlan = [...d.series.values()].flatMap((s) => {
    const c = s.culture;
    const etape = etapeDe(l.action.type, s.mode);
    if (etape === null || !memeEspece(c, culture.especeId, culture.nomEspece) || (culture.varieteId !== null && c.varieteId !== null && c.varieteId !== culture.varieteId)) return [];
    // Prévue sans variété, dictée avec : proposée, sauf refus.
    const sansVariete = culture.varieteId !== null && c.varieteId === null;
    if ((sansVariete && l.seriePrevue === false) || (semer && l.semis !== null && s.mode !== l.semis)) return [];
    const fait = s.faits.get(etape) ?? (etape === 'semis_pepiniere' ? s.faits.get('plantation') : undefined) ?? null;
    const prevu = etape === 'semis_pepiniere' ? s.prevuPepiniere : s.prevuMiseEnPlace;
    const reference = fait ?? prevu;
    const communes = c.emplacements.filter((e) => dites.has(e.id));
    if (reference === null || communes.length === 0 || (fait === null && communes.length < c.emplacements.length)) return [];
    const jours = Math.abs(ecart(reference, l.date));
    return jours > (fait === null ? ECART_PREVU_MAX : ECART_REDITE_MAX) ? [] : [{ culture: c, mode: s.mode, sansVariete, communes, etape, fait, prevu: reference, jours }];
  });
  auPlan.sort((a, b) => Number(a.sansVariete) - Number(b.sansVariete) || a.jours - b.jours || (a.culture.cibleId < b.culture.cibleId ? -1 : 1));
  const couvertes = new Set<string>();
  const retenues = auPlan.filter((s) => {
    if (s.communes.some((e) => couvertes.has(e.id))) return false;
    for (const e of s.communes) couvertes.add(e.id);
    return true;
  });

  // T144 : un nombre de plants à venir s'ajoute à côté de ce qui est déjà prévu ; il ne le remplace pas.
  const enPlus = l.plants !== null && futur;
  const incomplete = enPlus ? undefined : retenues.find((s) => s.sansVariete);
  if (incomplete !== undefined && l.seriePrevue === null) {
    const quoi = `${incomplete.culture.espece} sans variété, ${incomplete.fait === null ? 'prévue' : 'notée'} le ${jourDeSemaine(incomplete.prevu)} sur ${incomplete.communes.map((e) => e.code).join(', ')}`;
    return { problemes: ['serie_prevue'], messages: [`Au plan : ${quoi}.`], ecritures: [], semis };
  }

  const alertes: Alerte[] = [];
  const messages: string[] = [];
  const ecritures: Ecriture[] = [];
  for (const s of retenues) {
    const codes = s.communes.map((e) => e.code).join(', ');
    if (s.fait !== null) {
      alertes.push('deja_fait');
      messages.push(`Déjà noté le ${jourDeSemaine(s.fait)} sur ${codes} : rien à écrire.`);
    } else if (futur) {
      alertes.push('deja_prevu');
      messages.push(`Déjà au plan pour le ${jourDeSemaine(s.prevu)} sur ${codes} : ${enPlus ? 'ces plants s’y ajoutent, sur la place qui reste' : 'rien à ajouter'}.`);
    } else {
      ecritures.push({ sorte: 'fait', culture: s.culture, etape: s.etape });
      messages.push(`${nomCulture(s.culture)} était au plan pour le ${jourDeSemaine(s.prevu)} sur ${codes} : la série sera notée faite, sans doublon.${s.sansVariete ? ' Sa variété reste à compléter dans Planches.' : ''}`);
    }
  }
  const modePrevu = retenues[0]?.mode;
  const semisPrevu: ModeSemis | true | null = semis !== null && (modePrevu === 'semis_direct' || modePrevu === 'plant_maison') ? modePrevu : semis;
  const base = { alertes, messages, semis: semisPrevu };
  const reste = enPlus ? planches : planches.filter((p) => !couvertes.has(p.id));
  let repartir: ARepartir | undefined;
  if (l.plants !== null && !enPlus && retenues.length > 0 && reste.length > 0) {
    // Répartir le nombre dit sur les autres planches, ou pas : cela ne se devine pas, et rien de dit ne disparaît.
    repartir = { couvertes: planches.filter((p) => couvertes.has(p.id)).map((p) => p.code).join(', '), autres: reste.map((p) => p.code).join(', '), plants: plantsEnClair(l.plants) };
    if (l.plantsAilleurs === null) return { ...base, aRepartir: repartir, problemes: ['plants_a_repartir'], messages: [...messages, `${repartir.plants} dits pour ${repartir.couvertes} et ${repartir.autres} ; la série existe déjà sur ${repartir.couvertes}.`], ecritures };
  }
  if (l.plants !== null && !enPlus && retenues.length > 0 && l.plantsAilleurs !== true) {
    // Planté : la série du plan est notée faite ; répartir en plus le même nombre compterait les plants deux fois.
    if (repartir !== undefined) messages.push(`Rien n’est noté sur ${repartir.autres}.`);
    messages.push(`Les ${plantsEnClair(l.plants)} dits ne changent pas la longueur de cette série : corrigez-la dans Planches si besoin.`);
    return { ...base, aRepartir: repartir, problemes: [], ecritures };
  }
  if (reste.length === 0) return { ...base, problemes: [], ecritures };

  const possibles = itinerairesPour(d, l.action.type, culture, reste);
  const modes = possibles.map((i) => modeDe(objetJson(i.parametresTexte)));
  const modesSemis = semer ? (['semis_direct', 'plant_maison'] as const).filter((m) => modes.includes(m)) : [];
  // En place ou en pépinière : pas la même date ni le même travail, on ne choisit pas.
  if (modesSemis.length > 1 && l.semis === null) return { ...base, modesSemis, problemes: ['semis_a_preciser'], ecritures };
  const itineraires = l.semis === null ? possibles : possibles.filter((_, i) => modes[i] === l.semis);
  const itineraire = itineraires.find((i) => i.id === l.itineraireId) ?? itinerairePropose(itineraires, semaineDe(l.date));
  if (itineraire === null) return { ...base, modesSemis, problemes: ['itineraire_manquant'], ecritures };
  const mode = modeDe(objetJson(itineraire.parametresTexte));
  const ancre = semer || mode === 'semis_direct' ? 'semis' : 'plantation';
  const dejaPrises = new Map<string, OccupationLue[]>();
  for (const r of reservees) dejaPrises.set(r.emplacementId, [...(dejaPrises.get(r.emplacementId) ?? []), r.occupation]);
  const densiteDite = lireDensite(l.densite);
  const calculAu = (date: string): Calcul =>
    calculer(
      { bib, exclure: new Set(), enPlus: dejaPrises },
      {
        ...(l.plants === null ? {} : { plants: String(l.plants), densite: densiteDite }),
        culture,
        itineraireId: itineraire.id,
        parametresTexte: itineraire.parametresTexte,
        ancre,
        semaine: semaineDe(date),
        ancreGardee: date as DateCalendaire,
        emplacements: reste.map((p) => ({ id: p.id, longueur: String(p.sorte === 'gouttiere' ? (p.nombrePains ?? 0) : p.longueurM) })),
      },
    );
  /** Une ligne précédente de la dictée prend déjà la place. */
  const prise = (c: Calcul): string | undefined => {
    const { dates } = c;
    // T144 : les plants se rangent après les lignes précédentes.
    return dates === null || l.plants !== null ? undefined : reste.find((p) => reservees.some((r) => r.emplacementId === p.id && r.du < dates.finRecolte && dates.miseEnPlace < r.au))?.code;
  };
  const calcul = calculAu(l.date);
  const commun = { ...base, itineraires, itineraireId: itineraire.id, modesSemis, semis: ancre !== 'semis' ? null : mode === 'plant_maison' ? mode : ('semis_direct' as const) };
  const { remplissage } = calcul;
  const manqueDensite = l.plants === null ? [] : densiteManquante(objetJson(itineraire.parametresTexte), {});
  const rempli = { ...commun, aRepartir: repartir, ...(remplissage === null ? {} : { remplissage }), ...(manqueDensite.length === 0 ? {} : { manqueDensite }) };
  if (remplissage !== null && remplissage.manque.length > 0) return { ...rempli, remplissage: undefined, problemes: ['densite_manquante'], ecritures };
  if (remplissage !== null && remplissage.places.length === 0) return { ...rempli, problemes: ['aucune_place'], ecritures };
  if (calcul.manque !== null || calcul.dates === null || calcul.ancreDate === null) {
    if (calcul.manque !== null) messages.push(calcul.manque);
    return { ...commun, problemes: ['itineraire_manquant'], ecritures };
  }
  const { dates } = calcul;

  let semaineLibre: string | null = null;
  const redite = prise(calcul);
  if (calcul.conflits.length > 0 || redite !== undefined) {
    alertes.push('conflit');
    messages.push(
      ...calcul.conflits.map((c) => {
        const code = reste.find((p) => p.id === c.emplacementId)?.code ?? '';
        const [, cultures] = c.texte.split(' : ');
        return cultures !== undefined && (c.sorte === 'surcharge' || c.sorte === 'chevauchement') ? `${code} est déjà occupée : ${cultures}.` : `${c.texte}.`;
      }),
    );
    if (redite !== undefined) messages.push(`${redite} est déjà prise par une autre ligne de cette dictée.`);
    // T142 : une pérenne en place ne libère pas la planche ; inutile de chercher.
    const jamaisLibre = reste.some((p) => (bib.occupationsPar.get(p.id) ?? []).some(({ occupation }) => occupation.occupant.sorte === 'plantation' && periodeOccupation(occupation).au === null && periodeOccupation(occupation).du <= l.date));
    // Les mêmes règles, semaine après semaine, tant qu'une saison de la ferme existe (deux ans au plus).
    for (let n = 1; !jamaisLibre && n <= 104 && semaineLibre === null; n++) {
      const lundi = lundiApres(l.date as DateCalendaire, n);
      const c = calculAu(lundi);
      if (c.saisonId === null) break;
      if (c.conflits.length === 0 && prise(c) === undefined) semaineLibre = lundi;
    }
    if (semaineLibre === null) messages.push('Aucune semaine libre d’ici la fin des saisons de la ferme.');
  }
  // T157 : libre d'après le plan, mais pas à coup sûr ; même avertissement que le formulaire d'une série.
  if (calcul.aVerifier.length > 0) messages.push(`${calcul.aVerifier.slice(0, 3).map((e) => e.texte).join(' ; ')}${calcul.aVerifier.length > 3 ? ` ; et ${String(calcul.aVerifier.length - 3)} autres planches` : ''}. À vérifier sur place.`);
  const [rouge] = calcul.alertes.filter((a) => a.niveau === 'rouge');
  if (calcul.alertes.length > 0) {
    alertes.push('rotation');
    messages.push(...calcul.alertes.map((a) => `Rotation : ${a.nomFamille} en ${String(a.annee)} sur ${a.lieu}, ${String(a.alerte.delais[a.niveau === 'rouge' ? 'minimalAns' : 'conseilleAns'])} ans ${a.niveau === 'rouge' ? 'au moins' : 'conseillés'} avant ${a.code}.`));
  }
  if (calcul.saisonId === null) return { ...rempli, problemes: ['saison_manquante'], semaineLibre, ecritures };
  const manquants = remplissage?.manquants ?? 0;
  const prises = new Set(calcul.places.map((p) => p.id));
  const parId = planchesParId(bib);
  const famille = bib.especes.find((e) => e.id === culture.especeId)?.familleId ?? '';
  ecritures.push({
    sorte: 'serie',
    serie: {
      saisonId: calcul.saisonId,
      especeId: culture.especeId,
      varieteId: culture.varieteId,
      itineraireId: itineraire.id,
      parametresTexte: remplissage === null ? itineraire.parametresTexte : noterPlants(itineraire.parametresTexte, plantsANoter(remplissage, objetJson(itineraire.parametresTexte), densiteDite)),
      ancre,
      ancreDate: calcul.ancreDate,
      dates,
      emplacements: calcul.places.map((p) => (parId.get(p.id)?.sorte === 'gouttiere' ? { id: p.id, unite: 'pains', pains: p.quantite } : { id: p.id, unite: 'longueur', longueurM: p.quantite, positionM: p.positionM })),
      taille: calcul.nombrePlants === null ? { unite: 'longueur', longueurM: calcul.longueurTotale } : { unite: 'plants', nombrePlants: calcul.nombrePlants },
    },
    rotation: rouge === undefined ? null : { famille, delaiAns: rouge.alerte.delais.minimalAns },
    culture: {
      especeId: culture.especeId,
      varieteId: culture.varieteId,
      espece: culture.nomEspece,
      variete: culture.nomVariete,
      unite: 'kg',
      famille: null,
      emplacements: reste.filter((p) => prises.has(p.id)).map((p) => ({ id: p.emplacement.id, code: p.code, zone: p.nomZone })),
    },
    etape: futur ? null : etapeDe(l.action.type, mode),
  });
  return {
    ...rempli,
    ...(remplissage === null ? {} : { titre: `${libelleCulture(culture)} : ${plantsEnClair(remplissage.plants)}${manquants > 0 ? ` (${manquantsEnClair(manquants)})` : ''}` }),
    problemes: manquants > 0 && l.manquantsAcceptes !== manquants ? ['plants_sans_place'] : [],
    semaineLibre,
    ecritures,
  };
}

/** Ce qui a été tapé pour compter les plants ; rien tant que ce n'est pas un nombre positif. */
function lireDensite(t: TexteDensite): DensiteSaisie {
  const nombre = (v: string | undefined, entier: boolean): number | null => {
    const n = lireLongueur(v ?? '');
    return n !== null && n > 0 && (!entier || Number.isInteger(n)) ? n : null;
  };
  return { rangs: nombre(t.rangs, true), ecartementCm: nombre(t.ecartement, false), plantsParPain: nombre(t.plants_par_pain, true) };
}

// ── Récolter ─────────────────────────────────────────────────────────────────────────────────

/** « Asperge (A-01, A-02) » ; deux fois la même culture sur les mêmes planches : l'année de plantation en plus. */
function choixRecoltes(d: DonneesDictee, trouvees: readonly Recoltable[]): readonly Choix[] {
  const nom = ({ culture, emplacements }: Recoltable): string => `${nomCulture(culture)}${emplacements.length === 0 ? '' : ` (${emplacements.map((e) => e.code).join(', ')})`}`;
  const noms = trouvees.map(nom);
  return trouvees
    .map((x) => {
      const libelle = nom(x);
      const plantee = noms.filter((n) => n === libelle).length < 2 ? undefined : d.plantables.planches.flatMap((p) => p.enTerre).find((p) => p.plantationId === x.culture.plantationId);
      return { cle: x.culture.cibleId, libelle: plantee === undefined ? libelle : `${libelle}, ${libellePlantee(plantee.datePlantation, plantee.precisionDate)}` };
    })
    .sort((a, b) => comparerNoms(a.libelle, b.libelle));
}

/** La quantité dite reste montrée pendant qu'on choisit la culture. */
function titreAChoisir(d: DonneesDictee, l: Ligne): { readonly titre?: string } {
  const culture = choixCulture(d, l);
  if (culture === null || l.quantite === null) return {};
  return { titre: `${libelleCulture(culture)} : ${l.unite === null ? String(l.quantite).replace('.', ',') : quantiteAvecUnite(l.quantite, l.unite)}` };
}

/** T183b : ce qui est dit de la phrase, tant que la ligne la suit ; ce qui se choisit, tant que rien ne l'est. */
function annoncesRecolte({ recolte, action, ...l }: Ligne): readonly string[] {
  if (recolte === null) return [];
  const suit = l.especeId === action.especeId && l.varieteId === action.varieteId && l.emplacementIds.join() === action.emplacementIds.join() && l.date === action.date && (l.quantite === action.quantite || (l.quantite === null && recolte.auChoix !== undefined)) && l.unite === action.unite && l.cible === null;
  const { auChoix, annonce = '', note } = recolte;
  const choix = auChoix === undefined || l.quantite !== null ? [] : [`Votre phrase dit ${quantiteDictee(auChoix.phrase, l.unite)}, l’assistant a compris ${quantiteDictee(auChoix.assistant, l.unite)}. Touchez la bonne.`];
  return [...choix, ...(suit && annonce !== '' ? [annonce] : []), ...(suit && note !== undefined ? [note] : [])];
}
export const quantiteDictee = (q: number, unite: UniteRecolte | null): string => (unite === null ? String(q).replace('.', ',') : quantiteAvecUnite(q, unite));

function recolter({ d, aujourdhui, quantites, dites: avant, arrachees }: ContexteAnalyse, l: Ligne, planches: readonly PlancheLue[]): Partie {
  if (l.recolte?.lieu === 'a_choisir' && l.recolte.cultureDAbord === true && l.especeId === null) return { problemes: ['culture_manquante'], perenne: [], ecritures: [] };
  const lues = recoltables(d, l, aujourdhui, arrachees);
  if (lues.enLecture) return { problemes: ['cultures_en_lecture'], ecritures: [] };
  // T183b : une série à choisir se présente comme une pérenne.
  const perenne = lues.perennes.length > 0 || (l.recolte?.lieu === 'a_choisir' && l.recolte.parmi !== undefined);
  if (planches.length === 0 && !perenne) return { problemes: [], ecritures: [] };
  const trouvees = [...lues.perennes, ...lues.series];
  const cibles = choixRecoltes(d, trouvees);
  // T182 : l'assistant avait rendu un lieu que la phrase ne dit pas ; même seule, la culture se choisit.
  const aChoisir = trouvees.length > 1 || l.recolte?.lieu === 'a_choisir';
  const choisie = aChoisir ? trouvees.find((x) => x.culture.cibleId === l.cible) : trouvees[0];
  const messages: string[] = lues.arrachees.length === 0 ? [] : [`Arraché avant ce jour, dans la même phrase : ${lues.arrachees.join(', ')}. Pas compté.`];
  const problemes: ProblemeLigne[] = [];
  if (perenne && l.recolte?.lieu === 'planches') {
    // Une planche nommée qui n'en porte pas ne se tait pas.
    const vides = planches.filter((p) => !trouvees.some((x) => x.emplacements.some((e) => e.id === p.id))).map((p) => p.code);
    if (vides.length > 0) {
      problemes.push('culture_introuvable');
      messages.push(`Rien à récolter sur ${vides.join(', ')} ce jour-là : décochez ${vides.length === 1 ? 'cette case' : 'ces cases'}.`);
    }
  }
  if (choisie === undefined) return { problemes: [...problemes, trouvees.length === 0 ? 'culture_introuvable' : 'culture_a_choisir'], messages, cibles, ecritures: [], ...(perenne ? { perenne: [], ...titreAChoisir(d, l) } : {}) };
  // Seules les planches dites sont notées récoltées (et jugées pour le délai avant récolte).
  const culture: CultureRecoltee = { ...choisie.culture, emplacements: choisie.emplacements };
  if (perenne && l.recolte?.lieu === 'planches') {
    const autres = planches.filter((p) => !culture.emplacements.some((e) => e.id === p.id) && trouvees.some((x) => x.emplacements.some((e) => e.id === p.id))).map((p) => p.code);
    if (autres.length > 0) messages.push(`${autres.join(', ')} : une autre culture, pas comptée ici.`);
  }
  if (l.varieteId !== null && culture.varieteId === null && culture.cible?.sorte !== 'serie') messages.push('Variété pas notée sur cette plantation : la récolte se note sans elle.');
  // La référence d'une série ou d'une campagne ne dépend ni du jour ni des planches dites ; celle d'une pérenne sans campagne, si.
  const reference: ReferenceDemandee = { cle: culture.cible === null ? `${culture.cibleId}:${l.date}:${culture.emplacements.map((e) => e.id).join()}` : culture.cibleId, culture, date: l.date };
  const interdite = alerteRecolte(d.traitements, culture.emplacements, l.date, culture.cibleId);
  // L'alerte acceptée ne vaut que pour cette culture et ce jour.
  const cleInterdite = interdite === null ? undefined : `${culture.cibleId}:${l.date}:${interdite}`;
  const unite = l.unite ?? culture.unite;
  const uniteADire = l.recolte?.uniteADire === true && l.unite === null;
  // T162 : la question s'ajoute ; la quantité dite et son unité ne changent pas.
  const posee = l.quantite === null ? null : (quantites?.get(reference.cle)?.(l.quantite, unite, avant?.get(culture.cibleId)) ?? null);
  const acceptation = `${culture.cibleId}:${l.date}:${String(l.quantite)}:${unite}`;
  const etonnement = posee === null || l.quantitesVues.includes(acceptation) ? undefined : { ...posee, acceptation };
  return {
    recolte: reference,
    etonnement,
    titre: l.quantite === null ? nomCulture(culture) : `${nomCulture(culture)} : ${uniteADire ? String(l.quantite).replace('.', ',') : quantiteAvecUnite(l.quantite, unite)}`,
    cibles: aChoisir ? cibles : [],
    // Le délai avant récolte d'abord.
    problemes: [
      ...problemes,
      ...(cleInterdite !== undefined && l.recolteAcceptee !== cleInterdite ? ['recolte_interdite' as const] : []),
      ...(l.recolte?.auChoix !== undefined && l.quantite === null && !l.aCorriger.includes('quantite_manquante') ? ['quantite_a_choisir' as const] : []),
      ...(uniteADire && l.quantite !== null ? ['unite_manquante' as const] : []),
      ...(etonnement === undefined ? [] : ['quantite_etonnante' as const]),
    ],
    messages: interdite === null ? messages : [interdite, ...messages],
    ...(cleInterdite === undefined ? {} : { interdite: cleInterdite }),
    ...(perenne ? { perenne: culture.emplacements } : {}),
    ecritures: l.quantite === null ? [] : [{ sorte: 'recolte', culture, quantite: l.quantite, unite, note: interdite === null ? null : noteMalgreAlerte(interdite) }],
  };
}

// ── Fait : un travail prévu ──────────────────────────────────────────────────────────────────

function travailFait({ d }: ContexteAnalyse, l: Ligne, planches: readonly PlancheLue[]): Partie {
  const dites = new Set(planches.map((p) => p.id));
  const ici = d.taches.filter((t) => t.tache.etape !== 'debut_recolte' && convient(d, t.culture, l) && t.culture.emplacements.some((e) => dites.has(e.id)));
  // Une tâche par culture et par travail : la dernière occurrence due (elle solde les précédentes), sinon la prochaine.
  const parTravail = new Map<string, TacheJour>();
  for (const t of ici) {
    const cle = `${t.culture.cibleId}:${libelleTache(t)}`;
    const autre = parTravail.get(cle);
    const due = (x: TacheJour) => x.tache.datePrevue <= l.date;
    if (autre === undefined || (due(t) && (!due(autre) || t.tache.datePrevue > autre.tache.datePrevue)) || (!due(autre) && t.tache.datePrevue < autre.tache.datePrevue)) parTravail.set(cle, t);
  }
  const taches = [...parTravail.values()];
  const noms = uniques(taches.map(libelleTache)).sort(comparerNoms);
  const cibles = noms.map((nom) => ({ cle: nom, libelle: capitale(nom) }));
  const dit = l.action.tache ?? '';
  const exacts = designes(dit, noms.map((nom) => ({ nom }))).map((x) => x.nom);
  const proches = exacts.length > 0 ? exacts : noms.filter((n) => ressemble(dit, n));
  const choisi = l.cible !== null && noms.includes(l.cible) ? l.cible : proches.length === 1 ? proches[0] : undefined;
  const titre = capitale(choisi ?? (dit === '' ? 'Travail' : dit));
  if (choisi === undefined) {
    // Rien de prévu là : un travail connu se choisit, et se note en plus.
    const connu = noms.length === 0 && l.cible !== null ? detailTravail(l.cible) : null;
    if (connu !== null && planches.length > 0) return { titre: capitale(l.cible ?? ''), cibles: TRAVAUX_CONNUS.map((x) => ({ cle: x, libelle: capitale(x) })), problemes: [], messages: ['Pas prévu au plan : noté en plus.'], ecritures: [{ sorte: 'terrain', saisie: { type: 'intervention', date: l.date as DateCalendaire, source: 'voix', culture: null, emplacementIds: planches.map((p) => p.emplacement.id), note: null, photos: [], remplaceEvenement: null, detail: connu } }] };
    return { titre, cibles: noms.length === 0 ? TRAVAUX_CONNUS.map((x) => ({ cle: x, libelle: capitale(x) })) : cibles, problemes: planches.length === 0 ? [] : ['travail_introuvable'], messages: planches.length > 0 && noms.length === 0 ? ['Aucun travail prévu sur ces planches cette semaine.'] : [], ecritures: [] };
  }
  // T157 : un arrachage ne vaut que pour les planches dites ; les autres restent en place, et à arracher.
  const partiel = (t: TacheJour): TacheJour => (t.tache.etape === 'arrachage' ? { ...t, culture: { ...t.culture, emplacements: t.culture.emplacements.filter((e) => dites.has(e.id)) } } : t);
  const entieres = taches.filter((t) => libelleTache(t) === choisi);
  const retenues = entieres.map(partiel);
  const restent = uniques(entieres.filter((t) => t.tache.etape === 'arrachage').flatMap((t) => t.culture.emplacements).filter((e) => !dites.has(e.id)).map((e) => e.code));
  const ailleurs = uniques(retenues.flatMap((t) => t.culture.emplacements).filter((e) => !dites.has(e.id)).map((e) => e.code));
  return {
    titre: `${titre} : ${uniques(retenues.map((t) => nomCulture(t.culture))).join(', ')}`,
    cibles: proches.length === 1 ? [] : cibles,
    problemes: [],
    messages: [
      ...(ailleurs.length === 0 ? [] : [`La série couvre aussi ${ailleurs.join(', ')} : le travail y sera noté fait également.`]),
      ...(restent.length === 0 ? [] : [`Reste en place sur ${restent.join(', ')}.`]),
    ],
    ecritures: retenues.map((tache) => ({ sorte: 'travail', tache })),
  };
}

// ── Une ligne, puis toutes ───────────────────────────────────────────────────────────────────

type Partielle = (ctx: ContexteAnalyse, l: Ligne, planches: readonly PlancheLue[], reservees: readonly Reservation[], etat: Etat) => Partie;
const PARTIES: Readonly<Record<'planter' | 'semer' | 'recolter' | 'fait', Partielle>> = { planter: mettreEnPlace, semer: mettreEnPlace, recolter, fait: travailFait };

// ── Plantation pérenne (T142) ────────────────────────────────────────────────────────────────

/** Le jour où la place est prise à coup sûr (année seule : le dernier, ou aujourd'hui). */
const auPlusTard = (l: Ligne, aujourdhui: string): string => debutCertain({ prevuDu: l.date as DateCalendaire, prevuAu: SANS_FIN as DateCalendaire, reel: null, ...(l.precisionDate === 'annee' ? { anneeSeule: true, saisieLe: aujourdhui as DateCalendaire } : {}) });

/** Les planches que le problème de choix met en cause, nommées. */
function planchesNommees(d: DonneesDictee, l: Ligne): readonly string[] {
  const codes = l.planchesEnCause.flatMap((id) => d.plantables.planches.find((p) => p.id === id)?.code ?? []);
  if (codes.length === 0) return [];
  if (l.aCorriger.includes('planches_non_placees')) return [phraseNonPlacees(codes)];
  return l.aCorriger.includes('cote_ambigu') || l.aCorriger.includes('groupes_chevauches') || l.aCorriger.includes('rien_a_arracher') ? [`En cause : ${codes.join(', ')}.`] : [];
}

/** T154 : le nombre dit ne va pas avec les planches nommées ; elles font foi, et on le dit. */
const nombreAutre = (l: Ligne): readonly string[] => (l.action.nombreDit === undefined ? [] : [`Vous avez dit ${String(l.action.nombreDit)} : ce sont les planches nommées qui comptent.`]);

function analyserPlantation({ d, aujourdhui }: ContexteAnalyse, l: Ligne, reservees: readonly Reservation[]): Analyse {
  const planches = l.emplacementIds.flatMap((id) => d.plantables.planches.find((p) => p.id === id) ?? []);
  const problemes: ProblemeLigne[] = [...l.aCorriger];
  if (planches.length < l.emplacementIds.length) problemes.push('planche_inconnue');
  else if (planches.length === 0 && !problemes.some((p) => PROBLEMES_LIEU.has(p))) problemes.push('emplacement_manquant');
  if (l.varieteId !== null && !d.bib.varietes.some((v) => v.id === l.varieteId && v.especeId === l.especeId)) problemes.push('variete_inconnue');
  const sansDate = problemes.some((p) => PROBLEMES_DATE.has(p));
  if (!sansDate && l.date > aujourdhui) problemes.push('date_future');
  const conflits = sansDate ? [] : conflitsPlantation(planches, l.date, l.precisionDate, aujourdhui);
  const debut = auPlusTard(l, aujourdhui);
  const prises = planches.filter((p) => reservees.some((r) => r.emplacementId === p.id && debut < r.au)).map((p) => p.code);
  if (prises.length > 0) conflits.push(`${prises.join(', ')} : déjà pris par une autre ligne de cette dictée.`);
  const messages = [...annoncesPlantation(l), ...conflits, ...nombreAutre(l), ...planchesNommees(d, l)];
  const pasPlacees = nonPlacees(planches);
  if (pasPlacees.length > 0) messages.push(phraseNonPlacees(pasPlacees));
  if (l.plants !== null) messages.push(`${plantsEnClair(l.plants)}, notés avec la plantation.`);
  const culture = choixCulture(d, l);
  const restants = uniques(problemes);
  return {
    titre: culture === null ? 'Culture à choisir' : libelleCulture(culture),
    quand: sansDate ? 'date à préciser' : libellePlantee(l.date, l.precisionDate),
    lieu: planches.length === 0 ? (l.action.dit.zone ?? 'Planche à choisir') : lieuPlantation(planches),
    plantation: l.precisionDate === 'annee' ? dateEnClair(l.date, l.precisionDate) : l.date,
    problemes: restants,
    alertes: conflits.length > 0 ? ['conflit'] : [],
    messages,
    semaineLibre: null,
    itineraires: [],
    itineraireId: null,
    modesSemis: [],
    cibles: [],
    ecritures: restants.length > 0 || culture === null ? [] : [{ sorte: 'plantation', plantation: plantationAEcrire(culture, { datePlantation: l.date, precisionDate: l.precisionDate }, planches, l.plants) }],
  };
}

// ── Arracher (T154) ──────────────────────────────────────────────────────────────────────────

/** Une ligne d'arrachage : chaque planche nommée, ce qui y est en terre (plantation ou série), et ce qui reste en place. */
function analyserArrachage({ d, aujourdhui }: ContexteAnalyse, l: Ligne): Analyse {
  const planches = l.emplacementIds.flatMap((id) => d.plantables.planches.find((p) => p.id === id) ?? []);
  const ici = (p: PlancheAPlanter): readonly PlantationEnTerre[] => p.enTerre.filter((x) => (l.especeId === null || x.especeIds.includes(l.especeId)) && (l.varieteId === null || x.varieteId === l.varieteId));
  const series = enTerre(d, l.date > aujourdhui ? aujourdhui : l.date).filter((x) => x.sorte === 'serie' && deLaCulture(d, x, l) && planches.some((p) => x.emplacementIds.has(p.id)));
  const problemes: ProblemeLigne[] = [...l.aCorriger];
  if (planches.length < l.emplacementIds.length) problemes.push('planche_inconnue');
  else if (planches.length === 0 && !problemes.some((p) => PROBLEMES_LIEU.has(p))) problemes.push('emplacement_manquant');
  else if (planches.some((p) => ici(p).length === 0 && !series.some((x) => x.emplacementIds.has(p.id)))) problemes.push('rien_a_arracher');
  if (l.varieteId !== null && !d.bib.varietes.some((v) => v.id === l.varieteId)) problemes.push('variete_inconnue');
  if (l.date > aujourdhui) problemes.push('date_future');
  const touchees = [...new Map(planches.flatMap(ici).map((x) => [x.plantationId, x])).values()];
  // Sans culture dite ni touchée, elle se demande ; une planche touchée dit la sienne (`toucher`).
  if (l.especeId === null && touchees.length + series.length === 0 && !problemes.some((p) => PROBLEMES_CULTURE.has(p))) problemes.push('culture_manquante');
  if (!problemes.some((p) => PROBLEMES_DATE.has(p)) && touchees.some((x) => l.date < x.datePlantation)) problemes.push('avant_plantation');
  const travaux = series.map((x) => ({ x, tache: travailDArrachage(d, x.id) }));
  if (travaux.some((t) => t.tache === undefined)) problemes.push('travail_introuvable');
  if (!problemes.some((p) => PROBLEMES_DATE.has(p))) {
    const etat = etatDe(l, aujourdhui);
    if (etat === 'a_dire') problemes.push('fait_a_preciser');
    else if (etat === 'a_venir') problemes.push('pas_encore_fait');
  }
  const siennes = (x: PlantationEnTerre, parmi: readonly PlancheAPlanter[]) => parmi.filter((p) => p.enTerre.some((y) => y.plantationId === x.plantationId));
  const messages: string[] = [...(l.arrachage === undefined || l.arrachage.texte === '' ? [] : [l.arrachage.texte]), ...nombreAutre(l), ...planchesNommees(d, l)];
  // T183 : arracher tout se voit avant « Valider », avec son compte.
  const restentEnSerie = (x: EnTerre): readonly string[] => d.plantables.planches.filter((p) => x.emplacementIds.has(p.id) && !planches.includes(p)).map((p) => p.code);
  const entieres = touchees.length + series.length > 0 && touchees.every((x) => siennes(x, planches).length === siennes(x, d.plantables.planches).length) && series.every((x) => restentEnSerie(x).length === 0);
  const quoiEntier = series.length > 0 ? (touchees.length + series.length > 1 ? 'Tout ce qui est en place' : 'Toute la culture') : touchees.length > 1 ? `Toutes les ${String(touchees.length)} plantations` : 'Toute la plantation';
  const annonce = entieres ? `${quoiEntier} : ${comptePlanches(planches)}.` : undefined;
  for (const x of touchees) {
    const la = siennes(x, planches);
    const reste = siennes(x, d.plantables.planches).length - la.length;
    const nom = capitale(libellePlantee(x.datePlantation, x.precisionDate));
    messages.push(entieres && touchees.length === 1 ? `${nom}.` : `${nom} : ${la.map((p) => p.code).join(', ')}${reste === 0 ? (entieres ? '.' : ', toute cette plantation.') : ` ; ${reste === 1 ? 'une autre reste' : `${String(reste)} autres restent`} en place.`}`);
    if (reste > 0 && x.nombrePlants !== null) messages.push(`Ses ${String(x.nombrePlants)} plants notés restent sur ce qui est en place : corrigez ce nombre dans Planches.`);
  }
  for (const { x, tache } of travaux) {
    const restent = restentEnSerie(x);
    if (tache === undefined) messages.push(`${nomDuSol(d, x)} : le plan ne prévoit pas encore son arrachage. Notez-le dans Planches (la planche, puis « Arraché ? »), et ne le cochez pas ici.`);
    else if (restent.length > 0) messages.push(`Reste en place sur ${restent.join(', ')}${travaux.length > 1 ? ` (${nomCulture(tache.culture)})` : ''}.`);
  }
  if (l.quantite !== null) messages.push(`Quantité dite (${String(l.quantite)}) : elle ne se note pas avec un arrachage.`);
  const { annee } = l.action;
  if (annee !== undefined && annee !== Number(l.date.slice(0, 4)) && touchees.some((x) => Number(x.datePlantation.slice(0, 4)) !== annee)) messages.push(`Vous avez dit ${String(annee)} : vérifiez que ce sont les bonnes planches.`);
  const culture = choixCulture(d, l);
  const surPlace = uniques([...touchees.map((x) => d.bib.especes.find((e) => x.especeIds.includes(e.id))?.nom ?? ''), ...travaux.map(({ x }) => nomDuSol(d, x))]);
  const restants = uniques(problemes);
  const ecritures: Ecriture[] = [
    ...(touchees.length === 0 ? [] : [{ sorte: 'arrachage' as const, arrachages: touchees.map((x) => ({ plantationId: x.plantationId, date: l.date, emplacementIds: siennes(x, planches).map((p) => p.id) })) }]),
    // T157 : seulement les planches touchées ; les autres restent en place, et à arracher.
    ...travaux.flatMap(({ tache }) => (tache === undefined ? [] : [{ sorte: 'travail' as const, tache: { ...tache, culture: { ...tache.culture, emplacements: tache.culture.emplacements.filter((e) => l.emplacementIds.includes(e.id)) } } }])),
  ];
  return {
    titre: culture !== null ? libelleCulture(culture) : surPlace.length > 0 ? surPlace.join(', ') : (l.action.dit.variete ?? l.action.dit.espece ?? 'Culture à choisir'),
    quand: quandEnClair(l, aujourdhui, etatDe(l, aujourdhui), null),
    lieu: planches.length === 0 ? (l.action.dit.zone ?? 'Planche à choisir') : lieuPlantation(planches),
    plantation: null,
    problemes: restants,
    alertes: [],
    annonce,
    messages,
    semaineLibre: null,
    itineraires: [],
    itineraireId: null,
    modesSemis: [],
    cibles: [],
    ecritures: restants.length > 0 ? [] : ecritures,
  };
}
const nomDuSol = (d: DonneesDictee, x: EnTerre): string => d.bib.especes.find((e) => e.id === x.especeId)?.nom ?? 'Culture';

// ── Traiter (T143b) ──────────────────────────────────────────────────────────────────────────

/** Une ligne de traitement : le fond est dans ./traitement.ts ; ici, le jour et « C'est fait ? », comme les autres. */
function traiter({ d, aujourdhui }: ContexteAnalyse, l: Ligne, t: AnalyseTraitement, connus: TraitementsDar): Analyse {
  const permise = t.delai === null ? null : recoltePermise(connus, t.delai);
  const permisLe = permise === null ? [] : [permise.le === l.date ? 'Aucun délai avant récolte (0 jour).' : `Récolte permise à partir du ${jourMois(permise.le)}${permise.produit === null ? '' : ` (${permise.produit}, le délai le plus long)`}.`];
  const problemes: ProblemeLigne[] = [...t.problemes];
  if (l.date > aujourdhui) problemes.push('date_future');
  const etat = etatDe(l, aujourdhui);
  if (!problemes.some((p) => PROBLEMES_DATE.has(p))) {
    if (etat === 'a_dire') problemes.push('fait_a_preciser');
    else if (etat === 'a_venir') problemes.push('pas_encore_fait');
  }
  const planches = d.plantables.planches.filter((p) => l.emplacementIds.includes(p.id));
  const restants = uniques(problemes);
  return {
    titre: t.titre,
    quand: quandEnClair(l, aujourdhui, etat, null),
    lieu: planches.length > 0 ? lieuEnClair(planches) : t.codes.length > 0 ? t.codes.join(', ') : (l.action.dit.zone ?? (t.traitement.culture === null ? 'Culture à choisir' : 'Toute la culture')),
    plantation: null,
    problemes: restants,
    alertes: t.alertes,
    messages: uniques([...t.messages, ...permisLe, ...nombreAutre(l)]),
    semaineLibre: null,
    itineraires: [],
    itineraireId: null,
    modesSemis: [],
    cibles: [],
    ecritures: restants.length > 0 || t.saisie === null ? [] : [{ sorte: 'traitement', saisie: t.saisie, jour: aujourdhui }],
    traitement: { ...t.traitement, recolteAutoriseeLe: permise?.le ?? null },
  };
}

/** T143d : une saisie de terrain ; le fond est dans ./terrain.ts, ici le jour et « C'est fait ? », comme les autres. */
function saisir({ d, aujourdhui }: ContexteAnalyse, l: Ligne, t: TerrainLigne, doses: ReadonlyMap<Ligne, DoseLue>): Analyse {
  const a = analyserTerrain(d, aujourdhui, l, t, doses);
  const problemes: ProblemeLigne[] = [...a.problemes];
  if (l.date > aujourdhui) problemes.push('date_future');
  const etat = etatDe(l, aujourdhui);
  if (!problemes.some((p) => PROBLEMES_DATE.has(p))) {
    if (etat === 'a_dire') problemes.push('fait_a_preciser');
    else if (etat === 'a_venir') problemes.push('pas_encore_fait');
  }
  const planches = d.plantables.planches.filter((p) => l.emplacementIds.includes(p.id));
  const restants = uniques(problemes);
  return {
    titre: a.titre,
    quand: quandEnClair(l, aujourdhui, etat, null),
    lieu: a.lieu ?? (planches.length === 0 ? (l.action.dit.zone ?? 'Planche à choisir') : lieuEnClair(planches)),
    plantation: null,
    problemes: restants,
    alertes: a.alertes,
    messages: uniques([...a.messages, ...nombreAutre(l), ...(l.action.type === 'fait' ? motsNonNotes(l) : [])]),
    semaineLibre: null,
    itineraires: [],
    itineraireId: null,
    modesSemis: [],
    cibles: a.cibles,
    ecritures: restants.length > 0 ? [] : a.saisies.map((saisie) => ({ sorte: 'terrain' as const, saisie })),
    terrain: a.terrain,
  };
}

/** T143b : un produit ou une dose dits avec un autre geste (« désherbé au vinaigre ») ne s'y notent pas : on le dit. */
function motsNonNotes({ action: { mots } }: Ligne): readonly string[] {
  if (mots === undefined) return [];
  const { produit, dose, doseUnite, surface, cible, operateur, vanne, duree, volume, recette } = mots;
  const dits = [produit, dose === null ? doseUnite : `${String(dose).replace('.', ',')} ${doseUnite ?? ''}`.trim(), surface === null ? null : `${String(surface).replace('.', ',')} m²`, cible, operateur, vanne == null ? null : `vanne ${vanne}`, duree == null ? null : `${String(duree)} min`, volume == null ? null : `${String(volume).replace('.', ',')} m³`, recette ?? null].filter((x) => x !== null);
  return dits.length === 0 ? [] : [`Dit, mais pas noté avec ce geste : ${dits.join(', ')}. Pour un traitement, dites « traité ».`];
}

function analyser(ctx: ContexteAnalyse, l: Ligne, reservees: readonly Reservation[]): Analyse {
  // T144 : un nombre de plants illisible bloque ; ni l'ancien nombre ni des planches entières à sa place.
  if (l.plants !== null && Number.isNaN(l.plants)) {
    const a = analyserLisible(ctx, { ...l, plants: null }, reservees);
    return { ...a, problemes: [...a.problemes, 'plants_illisibles'], ecritures: [] };
  }
  return analyserLisible(ctx, l, reservees);
}

function analyserLisible(ctx: ContexteAnalyse, l: Ligne, reservees: readonly Reservation[]): Analyse {
  if (estArrachage(l)) return analyserArrachage(ctx, l);
  if (estPlantation(ctx.d, l)) return analyserPlantation(ctx, l, reservees);
  const { bib } = ctx.d;
  const possibles = planchesPossibles(ctx.d, l);
  const planches = l.emplacementIds.flatMap((id) => possibles.find((p) => p.id === id) ?? []);
  const problemes: ProblemeLigne[] = [...l.aCorriger];
  if (planches.length < l.emplacementIds.length) problemes.push('planche_inconnue');
  else if (planches.length === 0 && !problemes.some((p) => PROBLEMES_LIEU.has(p))) problemes.push('emplacement_manquant');
  if (l.especeId !== null && !bib.especes.some((e) => e.id === l.especeId)) problemes.push('espece_inconnue');
  if (l.varieteId !== null && !bib.varietes.some((v) => v.id === l.varieteId && v.especeId === l.especeId)) problemes.push('variete_inconnue');
  const etat = etatDe(l, ctx.aujourdhui);
  const enPlace = l.action.type === 'planter' || l.action.type === 'semer';
  // Un traitement est analysé à part, avec toute la phrase (`analyserTout`).
  const partie = PARTIES[l.action.type === 'planter' || l.action.type === 'semer' || l.action.type === 'recolter' ? l.action.type : 'fait'](ctx, l, planches, reservees, etat);
  // T182 : la culture dit le lieu ; sinon la planche se demande.
  if (partie.perenne !== undefined && (l.recolte?.lieu === 'partout' || l.recolte?.lieu === 'a_choisir')) problemes.splice(0, problemes.length, ...problemes.filter((p) => !PROBLEMES_LIEU.has(p)));
  problemes.push(...partie.problemes);
  // T183c : « 9 » ou « 90 » plants : les deux se proposent.
  if (l.miseEnPlace?.auChoix !== undefined && l.plants === null) problemes.push('plants_a_choisir');
  // Le jour d'abord, puis « C'est fait ? ».
  if (!enPlace && l.date > ctx.aujourdhui) problemes.push('date_future');
  if (enPlace && etat === 'a_venir' && l.date < ctx.aujourdhui) problemes.push('date_passee');
  if (!problemes.some((p) => PROBLEMES_DATE.has(p))) {
    if (etat === 'a_dire') problemes.push('fait_a_preciser');
    else if (!enPlace && etat === 'a_venir') problemes.push('pas_encore_fait');
  }
  // La culture non dite se lit sur la planche quand il n'y en a qu'une ; une pérenne se demande (T182).
  const trouvee = l.action.type === 'recolter' && partie.perenne === undefined && l.recolte?.cultureJetee !== true && partie.ecritures.length > 0;
  const restants = uniques(problemes).filter((p) => !(trouvee && p === 'culture_manquante'));
  const culture = choixCulture(ctx.d, l);
  return {
    titre: partie.titre ?? (culture === null ? (l.action.dit.variete ?? l.action.dit.espece ?? 'Culture à choisir') : libelleCulture(culture)),
    quand: quandEnClair(l, ctx.aujourdhui, etat, partie.semis ?? null),
    lieu: partie.perenne !== undefined && partie.perenne.length > 0 ? lieuPlantation(partie.perenne.map((e) => ({ code: e.code, nomZone: e.zone, sorte: ctx.d.plantables.planches.find((p) => p.id === e.id)?.sorte ?? 'planche' }))) : planches.length === 0 ? (l.action.dit.zone ?? (partie.perenne === undefined ? 'Planche à choisir' : (partie.cibles ?? []).length > 1 ? `${String(partie.cibles?.length)} cultures possibles` : 'Lieu à confirmer')) : lieuEnClair(planches),
    plantation: null,
    problemes: restants,
    alertes: uniques(partie.alertes ?? []),
    messages: uniques([...(l.recolte === null || l.recolte.pasDit.length === 0 ? [] : [`L’assistant l’a ajouté, la phrase ne le dit pas : ${l.recolte.pasDit.join(' ; ')}. Pas retenu.`]), ...annoncesRecolte(l), ...annoncesPlantation(l), ...(partie.messages ?? []), ...(l.action.jourPasDit === true && l.date === l.action.date ? ['Jour pas dit dans la phrase : vérifiez-le.'] : []), ...nombreAutre(l), ...motsNonNotes(l), ...planchesNommees(ctx.d, l)]),
    annonce: zoneEntiere(l, planches),
    semaineLibre: partie.semaineLibre ?? null,
    itineraires: partie.itineraires ?? [],
    itineraireId: partie.itineraireId ?? null,
    modesSemis: partie.modesSemis ?? [],
    cibles: partie.cibles ?? [],
    ...(partie.recolte === undefined ? {} : { recolte: partie.recolte, etonnement: partie.etonnement }),
    ...(partie.perenne === undefined ? {} : { planches: partie.perenne.map((e) => e.id) }),
    ...(partie.interdite === undefined ? {} : { interdite: partie.interdite }),
    remplissage: partie.remplissage,
    manqueDensite: partie.manqueDensite,
    aRepartir: partie.aRepartir,
    ecritures: restants.length > 0 ? [] : partie.ecritures,
  };
}

/** Les choix de T142 en sont : cocher les planches y répond. */
export const PROBLEMES_LIEU: ReadonlySet<ProblemeLigne> = new Set<ProblemeLigne>(['rien_a_arracher', 'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches', 'cote_ambigu', 'groupes_chevauches', 'zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant']);
export const PROBLEMES_CULTURE: ReadonlySet<ProblemeLigne> = new Set<ProblemeLigne>(['espece_inconnue', 'culture_manquante']);
export const PROBLEMES_DATE: ReadonlySet<ProblemeLigne> = new Set<ProblemeLigne>(['avant_plantation', 'date_ambigue', 'date_passee', 'date_future', 'date_incomprise', 'date_discordante']);

/** Ce qu'une écriture note fait sur une culture du plan ; deux fois la même clé serait refusé par la base. */
function cleDuFait(e: Ecriture, date: string): string[] {
  if (e.sorte === 'arrachage') return e.arrachages.flatMap((a) => a.emplacementIds.map((id) => `${a.plantationId}:arrachee:${id}`));
  if (e.sorte === 'fait') return [`${e.culture.cibleId}:${e.etape}`];
  if (e.sorte === 'traitement') {
    const { culture, emplacementIds, produit, date } = e.saisie;
    const cle = `${JSON.stringify(culture)}:traitee:${produit.id}:${date}`;
    return emplacementIds.length === 0 ? [cle] : emplacementIds.map((id) => `${cle}:${id}`);
  }
  if (e.sorte === 'terrain') {
    const { type, date, culture, emplacementIds, detail, note } = e.saisie;
    return [JSON.stringify([type, date, culture, emplacementIds, detail, note])];
  }
  // Une récolte ou une plantation rendue deux fois par le modèle : le stock ou le plan la compterait deux fois.
  if (e.sorte === 'recolte') return [JSON.stringify(['recolte', date, e.culture.cibleId, e.culture.emplacements.map((x) => x.id), e.quantite, e.unite])];
  if (e.sorte === 'serie') return [JSON.stringify(['serie', e.serie.especeId, e.serie.varieteId, e.serie.ancre, e.serie.ancreDate, e.culture.emplacements.map((x) => x.id)])];
  if (e.sorte === 'plantation') return [JSON.stringify(['plantation', e.plantation])];
  const { tache, culture } = e.tache;
  return [tache.etape === 'travail' ? e.tache.cle : `${culture.cibleId}:${tache.etape}`];
}

/** Analyse les lignes dans l'ordre : chacune voit la place prise par les précédentes. */
export function analyserTout(ctx: ContexteAnalyse, lignes: readonly Ligne[]): readonly Analyse[] {
  const reservees: Reservation[] = [];
  /** « Fait » déjà dits : numéro de la ligne qui les porte. */
  const dits = new Map<string, number>();
  /** T162 : ce que les lignes précédentes noteront, par culture. */
  const recoltees = new Map<string, QuantiteNotee[]>();
  // T143b : les traitements d'abord. Une quantité se partage entre plusieurs lignes, et une récolte de la même phrase voit leur délai.
  const doses = dosesDe(ctx, lignes);
  const lus = lignes.flatMap((l) => (l.action.type === 'traiter' ? [[l, analyserTraitement(ctx, l, lignes, doses)] as const] : []));
  const connus = lus.length === 0 ? ctx.d.traitements : avecTraitementsDictes(ctx.d.traitements, lus.flatMap(([, t]) => t.delai ?? []));
  const traitees = new Map(lus.map(([l, t]) => [l, traiter(ctx, l, t, connus)]));
  // T182 : « arraché le rang 1 hier, récolté ce matin » : ce rang n'y était plus.
  const arrachees = lignes.flatMap((l) => (!estArrachage(l) ? [] : analyserArrachage(ctx, l).ecritures.flatMap((e) => (e.sorte !== 'arrachage' ? [] : e.arrachages.flatMap((a) => a.emplacementIds.map((emplacementId) => ({ plantationId: a.plantationId, emplacementId, date: a.date })))))));
  const suite: ContexteAnalyse = { ...ctx, dites: recoltees, arrachees, ...(lus.length === 0 ? {} : { d: { ...ctx.d, traitements: connus } }) };
  return lignes.map((l, i) => {
    const a = traitees.get(l) ?? (l.terrain !== null ? saisir(suite, l, l.terrain, doses) : null) ?? analyser(suite, l, reservees);
    const faits = a.ecritures.flatMap((e) => cleDuFait(e, l.date));
    const premiere = faits.map((f) => dits.get(f)).find((n) => n !== undefined);
    if (premiere !== undefined) return { ...a, problemes: ['deja_dit'], messages: [`Déjà dit à la ligne ${String(premiere)} : retirez l’une des deux.`], ecritures: [] };
    for (const f of faits) dits.set(f, i + 1);
    for (const e of a.ecritures) if (e.sorte === 'recolte') recoltees.set(e.culture.cibleId, [...(recoltees.get(e.culture.cibleId) ?? []), e]);
    for (const e of a.ecritures) {
      if (e.sorte === 'plantation') {
        const du = auPlusTard(l, ctx.aujourdhui);
        for (const p of e.plantation.emplacements) {
          const planche = ctx.d.plantables.planches.find((x) => x.id === p.id);
          if (planche !== undefined) reservees.push({ emplacementId: p.id, du, au: SANS_FIN, occupation: occupationAVenir(planche, 'pains' in p ? { unite: 'places', nombrePlaces: p.pains } : { unite: 'longueur', longueurM: p.longueurM }, null, du, SANS_FIN) });
        }
      }
      if (e.sorte === 'serie') {
        const { miseEnPlace: du, finRecolte: au } = e.serie.dates;
        for (const p of e.serie.emplacements) {
          const planche = planchesParId(ctx.d.bib).get(p.id);
          if (planche !== undefined) reservees.push({ emplacementId: p.id, du, au, occupation: occupationAVenir(planche, p.unite === 'pains' ? { unite: 'places', nombrePlaces: p.pains } : { unite: 'longueur', longueurM: p.longueurM }, p.unite === 'pains' ? null : (p.positionM ?? null), du, au) });
        }
      }
    }
    return a;
  });
}
