/**
 * Semainier (T06) : ce qu'il y a à faire dans une semaine ISO, tiré du plan sans rien ressaisir.
 *
 * Fonction pure. Les dates d'une série sont recalées par ses réalisés (`appliquerRealises`, T02) ;
 * toute l'arithmétique passe par le jour absolu de `dates/`, sans objet `Date`.
 */
import { dateDepuisJourAbsolu, jourAbsolu, lundiDeSemaine } from '../dates/index.ts';
import type { DateCalendaire, SemaineIso } from '../dates/index.ts';
import { verifierExhaustif } from '../domaine/index.ts';
import type {
  CategorieIntervention,
  CultureConcernee,
  DatesPrevuesSerie,
  EtapeRealisee,
  Id,
  ModeItineraire,
  StatutSerie,
  TailleSerie,
  TravailPrevu,
} from '../domaine/index.ts';
import { ETAPES_SERIE, appliquerRealises } from './dates-serie.ts';
import type { EtapeSerie, RealisesSerie } from './dates-serie.ts';
import { etapeDuRepere, suiteTravail, tempsEstimeMinutes } from './travaux.ts';
import type { SuiteTravail } from './travaux.ts';

export interface EmplacementConcerne {
  readonly id: Id<'Emplacement'>;
  /** Emplacement.code ('T2-P03'). */
  readonly code: string;
  /** Nom de la zone de l'emplacement ('Tunnel 2'). */
  readonly zone: string;
}

/** Vue d'une série jointe à l'espèce, la variété et aux emplacements de ses occupations. */
export interface SerieSemainier {
  readonly id: Id<'Serie'>;
  readonly statut: StatutSerie;
  readonly mode: ModeItineraire;
  readonly culture: string;
  readonly variete: string | null;
  /** Dates prévues avant recalage par les réalisés. */
  readonly datesPrevues: DatesPrevuesSerie;
  readonly taille: TailleSerie;
  readonly emplacements: readonly EmplacementConcerne[];
  /** T22 : travaux prévus de l'instantané de la série ; absente = aucun. */
  readonly travauxPrevus?: readonly TravailPrevu[];
}

/** Vue d'une campagne de pérenne et de sa plantation. */
export interface CampagneSemainier {
  readonly id: Id<'Campagne'>;
  readonly culture: string;
  readonly variete: string | null;
  readonly debutRecoltePrevu: DateCalendaire | null;
  /** Au-delà (strictement), la tâche de début de récolte n'est plus listée ; `null` : pas de borne. */
  readonly finRecoltePrevue: DateCalendaire | null;
  readonly nombrePlants: number;
  readonly emplacements: readonly EmplacementConcerne[];
}

/**
 * Réalisés dérivés du journal par l'appelant. Une série ou une campagne absente des Map n'a
 * aucun réalisé ; pour une campagne, la date est celle de la première récolte saisie.
 */
export interface RealisesSemainier {
  readonly series: ReadonlyMap<Id<'Serie'>, RealisesSerie>;
  readonly campagnes: ReadonlyMap<Id<'Campagne'>, DateCalendaire>;
  /**
   * T22 : événements « intervention » en vigueur de chaque série (corrections et annulations
   * déjà appliquées par l'appelant) ; absente = aucune.
   */
  readonly interventions?: ReadonlyMap<Id<'Serie'>, readonly InterventionRealisee[]>;
}

/** Intervention réalisée sur une série : ce qui solde un travail prévu du même type. */
export interface InterventionRealisee {
  readonly date: DateCalendaire;
  readonly categorie: CategorieIntervention;
  /** Libellé du type, comparé au texte près au type du travail prévu. */
  readonly type: string;
  /**
   * T22b (Q24) : date prévue de la carte touchée par « Fait » (`detail.occurrenceVisee`) ;
   * absente ou null = saisie libre, soldée selon sa date réelle (règle de T22).
   */
  readonly occurrenceVisee?: DateCalendaire | null;
}

export type EtapeTache = EtapeRealisee | 'debut_recolte';

/** Tâche d'une étape de série ou de campagne (T06). */
export interface TacheEtape {
  readonly etape: EtapeTache;
  readonly cible: CultureConcernee;
  readonly culture: string;
  readonly variete: string | null;
  /** Triés par zone puis par code, en ordre naturel. */
  readonly emplacements: readonly EmplacementConcerne[];
  /** Campagne : `{ unite: 'plants', nombrePlants }`. */
  readonly taille: TailleSerie;
  /** Date recalée par les réalisés. */
  readonly datePrevue: DateCalendaire;
  readonly enRetard: boolean;
  /** 0 quand la tâche n'est pas en retard. */
  readonly joursDeRetard: number;
}

/** Travail prévu d'une tâche : le travail de l'instantané et sa position dans `travauxPrevus`. */
export type TravailDeTache = TravailPrevu & { readonly indice: number };

/** Tâche d'un travail prévu d'itinéraire (T22) : mêmes champs qu'une étape de série. */
export interface TacheTravail {
  readonly etape: 'travail';
  readonly cible: CultureConcernee;
  readonly culture: string;
  readonly variete: string | null;
  /** Les planches de la série, triées par zone puis par code. */
  readonly emplacements: readonly EmplacementConcerne[];
  readonly taille: TailleSerie;
  /** Date de l'occurrence (dates de la série recalées par les réalisés). */
  readonly datePrevue: DateCalendaire;
  readonly enRetard: boolean;
  readonly joursDeRetard: number;
  readonly travail: TravailDeTache;
  /** Temps estimé pour la série, en minutes ; `null` sans estimation. */
  readonly tempsEstimeMinutes: number | null;
}

export type TacheSemainier = TacheEtape | TacheTravail;

/**
 * Rang de tri d'une étape à date et emplacement égaux : l'arrachage d'abord (on libère la planche
 * avant de semer ou de planter), puis l'ordre chronologique.
 */
const RANG_TRI: Readonly<Record<EtapeSerie, number>> = {
  finRecolte: 0,
  semisPepiniere: 1,
  miseEnPlace: 2,
  debutRecolte: 3,
};

/** Ordre naturel français : 'T2-P9' avant 'T2-P10'. Créé une fois pour tout le module. */
const COLLATOR = new Intl.Collator('fr', { numeric: true });

function etapeTache(etape: EtapeSerie, mode: ModeItineraire): EtapeTache {
  switch (etape) {
    case 'semisPepiniere':
      return 'semis_pepiniere';
    case 'miseEnPlace':
      return mode === 'semis_direct' ? 'semis_direct' : 'plantation';
    case 'debutRecolte':
      return 'debut_recolte';
    case 'finRecolte':
      return 'arrachage';
    default:
      return verifierExhaustif(etape);
  }
}

/** Deux chaînes identiques sont égales sans passer par le collator, qui est coûteux. */
function comparerTextes(a: string, b: string): number {
  return a === b ? 0 : COLLATOR.compare(a, b);
}

function comparerEmplacements(a: EmplacementConcerne, b: EmplacementConcerne): number {
  return comparerTextes(a.zone, b.zone) || comparerTextes(a.code, b.code);
}

/** Copie triée (les entrées ne sont jamais modifiées). */
function trierEmplacements(emplacements: readonly EmplacementConcerne[]): readonly EmplacementConcerne[] {
  return emplacements.length < 2 ? [...emplacements] : [...emplacements].sort(comparerEmplacements);
}

/**
 * Rang d'un travail prévu à date et emplacement égaux : après l'arrachage, avant le semis et la
 * plantation (on prépare la planche avant de semer).
 */
const RANG_TRAVAIL = 0.5;

/** Tâche en construction, avec ses clés de tri. */
interface Candidate {
  readonly tache: TacheSemainier;
  readonly jour: number;
  readonly rangEtape: number;
  /** Identifiant de la série ou de la campagne. */
  readonly idCible: string;
  /** Indice du travail prévu (0 pour une étape) : départage final. */
  readonly indice: number;
  /** Rang du premier emplacement parmi ceux de la semaine, posé avant le tri (`classer`). */
  rangEmplacement: number;
}

/** Sans emplacement : en dernier. */
const SANS_EMPLACEMENT = Number.MAX_SAFE_INTEGER;

/** Bornes de la semaine et date du jour, en jours absolus, calculées une seule fois. */
interface Fenetre {
  readonly lundi: number;
  readonly dimanche: number;
  readonly aujourdhui: number;
}

/**
 * Retard en jours si la tâche doit figurer dans la semaine, `null` sinon. Elle y figure si sa
 * date tombe dans la semaine, ou si elle est d'avant la semaine et déjà en retard.
 */
function retardSiDansLaSemaine(jour: number, fenetre: Fenetre): number | null {
  if (jour > fenetre.dimanche) {
    return null;
  }
  const retard = fenetre.aujourdhui - jour;
  if (jour < fenetre.lundi && retard <= 0) {
    return null;
  }
  return retard > 0 ? retard : 0;
}

function comparerCandidates(a: Candidate, b: Candidate): number {
  const ta = a.tache;
  const tb = b.tache;
  if (ta.enRetard !== tb.enRetard) {
    return ta.enRetard ? -1 : 1;
  }
  if (a.jour !== b.jour) {
    return a.jour - b.jour;
  }
  if (a.rangEmplacement !== b.rangEmplacement) {
    return a.rangEmplacement - b.rangEmplacement;
  }
  if (a.rangEtape !== b.rangEtape) {
    return a.rangEtape - b.rangEtape;
  }
  // Ordre des chaînes (pas de collator) : le résultat ne dépend jamais de l'ordre d'entrée.
  if (a.idCible !== b.idCible) return a.idCible < b.idCible ? -1 : 1;
  return a.indice - b.indice;
}

/**
 * Trie les candidates. Les premiers emplacements sont d'abord classés une fois entre eux, pour
 * que le tri des tâches ne compare plus que des nombres. Tout est local à l'appel.
 */
function classer(candidates: Candidate[]): void {
  const rangs = new Map<EmplacementConcerne, number>();
  for (const c of candidates) {
    const premier = c.tache.emplacements[0];
    if (premier !== undefined) rangs.set(premier, 0);
  }
  let rang = 0;
  let precedent: EmplacementConcerne | undefined;
  for (const e of [...rangs.keys()].sort(comparerEmplacements)) {
    // Deux emplacements que l'ordre naturel ne départage pas ('P9' et 'P09') gardent le même rang.
    if (precedent !== undefined && comparerEmplacements(precedent, e) !== 0) rang++;
    rangs.set(e, rang);
    precedent = e;
  }
  for (const c of candidates) {
    const premier = c.tache.emplacements[0];
    if (premier !== undefined) c.rangEmplacement = rangs.get(premier) ?? SANS_EMPLACEMENT;
  }
  candidates.sort(comparerCandidates);
}

/**
 * Réalisés sans les étapes absentes des dates prévues (semis pépinière saisi sur un semis direct
 * ou un plant acheté) : ignorées plutôt que de faire planter le semainier. Même objet si tout va.
 */
function realisesCoherents(prevues: DatesPrevuesSerie, realises: RealisesSerie): RealisesSerie {
  if (realises.semisPepiniere === undefined || prevues.semisPepiniere !== undefined) {
    return realises;
  }
  const reste: Partial<Record<EtapeSerie, DateCalendaire>> = { ...realises };
  delete reste.semisPepiniere;
  return reste;
}

/** Emplacements distincts (par identifiant). */
function nombreDistincts(emplacements: readonly EmplacementConcerne[]): number {
  if (emplacements.length < 2) return emplacements.length;
  return new Set(emplacements.map((e) => e.id)).size;
}

/** Indice de la première occurrence au jour `jour` ou après ; `suite.nombre` s'il n'y en a pas. */
function premiereDepuis(suite: SuiteTravail, jour: number): number {
  const k = Math.ceil((jour - suite.debut) / suite.pas);
  // Un jour illisible (NaN) ne passe aucune occurrence.
  if (!(k > 0)) return 0;
  return k < suite.nombre ? k : suite.nombre;
}

/**
 * Nombre d'occurrences de la suite soldées par les interventions : chacune solde l'occurrence la
 * plus proche de sa date de référence (à égalité, la plus ancienne) et toutes les précédentes
 * (Q11). Date de référence : l'occurrence visée si l'intervention en porte une (T22b, Q24 :
 * jamais une occurrence postérieure à la carte touchée), sinon sa date réelle.
 */
function occurrencesSoldees(suite: SuiteTravail, travail: TravailPrevu, interventions: readonly InterventionRealisee[]): number {
  let soldees = 0;
  for (const i of interventions) {
    if (i.categorie !== travail.categorie || i.type !== travail.type) continue;
    const jour = jourAbsolu(i.occurrenceVisee ?? i.date);
    const apres = premiereDepuis(suite, jour);
    let plusProche = apres;
    if (apres === suite.nombre || (apres > 0 && jour - (suite.debut + (apres - 1) * suite.pas) <= suite.debut + apres * suite.pas - jour)) {
      plusProche = apres - 1;
    }
    if (plusProche + 1 > soldees) soldees = plusProche + 1;
  }
  return soldees;
}

/** Ce que les tâches d'une série partagent, le temps d'un appel. */
interface ContexteSerie {
  readonly serie: SerieSemainier;
  /** Jour absolu de chaque étape (dates recalées), dans l'ordre d'`ETAPES_SERIE`. */
  readonly jours: readonly (number | undefined)[];
  /** Index (ETAPES_SERIE) de la dernière étape réalisée, −1 sans réalisé. */
  readonly dernierRealise: number;
  readonly emplacements: () => readonly EmplacementConcerne[];
}

/** Date d'un jour absolu, formatée une seule fois par appel du semainier. */
type FormaterJour = (jour: number) => DateCalendaire;

/** Tâches des travaux prévus d'une série (T22). */
function ajouterTravaux(
  contexte: ContexteSerie,
  travaux: readonly TravailPrevu[],
  interventions: readonly InterventionRealisee[],
  fenetre: Fenetre,
  dateDuJour: FormaterJour,
  sortie: Candidate[],
): void {
  const { serie, jours, dernierRealise } = contexte;
  const jourEtape = (etape: EtapeSerie): number | undefined => jours[ETAPES_SERIE.indexOf(etape)];
  let distincts: number | null = null;
  for (let indice = 0; indice < travaux.length; indice++) {
    const travail = travaux[indice];
    if (travail === undefined) continue;
    const suite = suiteTravail(travail, jourEtape);
    if (suite === null) continue;
    let premiere = interventions.length === 0 ? 0 : occurrencesSoldees(suite, travail, interventions);
    // Caducité (Q23) : l'étape repère réalisée (ou rendue faite par une étape postérieure, Q11)
    // efface les occurrences datées avant elle, même sans intervention.
    const rangRepere = ETAPES_SERIE.indexOf(etapeDuRepere(travail.repere));
    const jourRepere = jours[rangRepere];
    if (jourRepere !== undefined && rangRepere <= dernierRealise) {
      premiere = Math.max(premiere, premiereDepuis(suite, jourRepere));
    }
    // Occurrences [premiere, fin[ : ni soldées, ni caduques, ni après la semaine.
    const fin = premiereDepuis(suite, fenetre.dimanche + 1);
    if (premiere >= fin) continue;
    // Une seule ligne en retard par travail : la plus récente avant aujourd'hui.
    const retard = Math.min(fin, premiereDepuis(suite, fenetre.aujourdhui)) - 1;
    const aVenir = Math.max(premiere, premiereDepuis(suite, Math.max(fenetre.lundi, fenetre.aujourdhui)));
    const enRetard = retard >= premiere;
    if (!enRetard && aVenir >= fin) continue;
    distincts ??= nombreDistincts(serie.emplacements);
    const tempsMinutes = tempsEstimeMinutes(travail.tempsEstime, { taille: serie.taille, nombreEmplacements: distincts });
    const travailDeTache: TravailDeTache = { ...travail, indice };
    for (let k = enRetard ? retard : aVenir; k < fin; k = k === retard ? aVenir : k + 1) {
      const jour = suite.debut + k * suite.pas;
      const joursDeRetard = jour < fenetre.aujourdhui ? fenetre.aujourdhui - jour : 0;
      sortie.push({
        jour,
        rangEtape: RANG_TRAVAIL,
        idCible: serie.id,
        indice,
        rangEmplacement: SANS_EMPLACEMENT,
        tache: {
          etape: 'travail',
          cible: { sorte: 'serie', serieId: serie.id },
          culture: serie.culture,
          variete: serie.variete,
          emplacements: contexte.emplacements(),
          taille: serie.taille,
          datePrevue: dateDuJour(jour),
          enRetard: joursDeRetard > 0,
          joursDeRetard,
          travail: travailDeTache,
          tempsEstimeMinutes: tempsMinutes,
        },
      });
    }
  }
}

function ajouterSerie(
  serie: SerieSemainier,
  realises: RealisesSerie | undefined,
  interventions: readonly InterventionRealisee[],
  fenetre: Fenetre,
  dateDuJour: FormaterJour,
  sortie: Candidate[],
): void {
  const prevues = serie.datesPrevues;
  const coherents = realises === undefined ? undefined : realisesCoherents(prevues, realises);
  const dates = coherents === undefined ? prevues : appliquerRealises(prevues, coherents);
  // Q11 : une étape réalisée vaut pour toutes les étapes antérieures.
  let dernierRealise = -1;
  if (coherents !== undefined) {
    for (const [index, etape] of ETAPES_SERIE.entries()) {
      if (coherents[etape] !== undefined) {
        dernierRealise = index;
      }
    }
  }
  let emplacements: readonly EmplacementConcerne[] | null = null;
  const jours = ETAPES_SERIE.map((etape) => {
    const date = dates[etape];
    return date === undefined ? undefined : jourAbsolu(date);
  });
  // Q12 : une seule ligne en retard par série, la première rencontrée (étapes en ordre chronologique).
  let retardListe = false;
  for (const [index, etape] of ETAPES_SERIE.entries()) {
    const date = dates[etape];
    const jour = jours[index];
    if (index <= dernierRealise || date === undefined || jour === undefined) {
      continue;
    }
    const retard = retardSiDansLaSemaine(jour, fenetre);
    if (retard === null || (retard > 0 && retardListe)) {
      continue;
    }
    retardListe ||= retard > 0;
    emplacements ??= trierEmplacements(serie.emplacements);
    sortie.push({
      jour,
      rangEtape: RANG_TRI[etape],
      idCible: serie.id,
      indice: 0,
      rangEmplacement: SANS_EMPLACEMENT,
      tache: {
        etape: etapeTache(etape, serie.mode),
        cible: { sorte: 'serie', serieId: serie.id },
        culture: serie.culture,
        variete: serie.variete,
        emplacements,
        taille: serie.taille,
        datePrevue: date,
        enRetard: retard > 0,
        joursDeRetard: retard,
      },
    });
  }
  const travaux = serie.travauxPrevus;
  if (travaux !== undefined && travaux.length > 0) {
    const tries = () => (emplacements ??= trierEmplacements(serie.emplacements));
    ajouterTravaux({ serie, jours, dernierRealise, emplacements: tries }, travaux, interventions, fenetre, dateDuJour, sortie);
  }
}

function ajouterCampagne(campagne: CampagneSemainier, fenetre: Fenetre, sortie: Candidate[]): void {
  const date = campagne.debutRecoltePrevu;
  const fin = campagne.finRecoltePrevue;
  if (date === null || (fin !== null && jourAbsolu(fin) < fenetre.aujourdhui)) {
    return;
  }
  const jour = jourAbsolu(date);
  const retard = retardSiDansLaSemaine(jour, fenetre);
  if (retard === null) {
    return;
  }
  sortie.push({
    jour,
    rangEtape: RANG_TRI.debutRecolte,
    idCible: campagne.id,
    indice: 0,
    rangEmplacement: SANS_EMPLACEMENT,
    tache: {
      etape: 'debut_recolte',
      cible: { sorte: 'campagne', campagneId: campagne.id },
      culture: campagne.culture,
      variete: campagne.variete,
      emplacements: trierEmplacements(campagne.emplacements),
      taille: { unite: 'plants', nombrePlants: campagne.nombrePlants },
      datePrevue: date,
      enRetard: retard > 0,
      joursDeRetard: retard,
    },
  });
}

/**
 * Tâches de la semaine ISO demandée, triées : en retard d'abord, puis par date, par zone et code
 * du premier emplacement (ordre naturel, sans emplacement en dernier), par étape (arrachage
 * d'abord), puis par identifiant.
 *
 * - Seules les séries 'prevue' et 'en_cours' comptent.
 * - Une étape réalisée, ou antérieure à une étape réalisée, ne donne plus de tâche.
 * - Un réalisé d'une étape absente des dates prévues est ignoré.
 * - Campagne : plus listée une fois sa fin de récolte prévue passée.
 * - Une tâche en retard (date prévue avant la date du jour) d'avant la semaine y est reprise,
 *   sans limite dans le temps.
 * - Une seule tâche en retard par série (Q12) : la plus ancienne étape non faite. Les tâches de
 *   la semaine pas encore en retard restent listées.
 * - T22 : les travaux prévus d'une série deviennent des tâches 'travail' (dates de
 *   `datesTravailPrevu` sur les dates recalées), soldées par une intervention du même type sur
 *   la série (l'occurrence la plus proche et les précédentes), caduques avant leur repère une
 *   fois celui-ci réalisé (Q23) ; une seule ligne en retard par travail, la plus récente, hors
 *   de la règle Q12 des étapes.
 * - RangeError si la semaine n'existe pas (S53 d'une année qui n'en a que 52).
 */
export function semainier(
  semaine: SemaineIso,
  series: readonly SerieSemainier[],
  campagnes: readonly CampagneSemainier[],
  realises: RealisesSemainier,
  dateDuJour: DateCalendaire,
): readonly TacheSemainier[] {
  const lundi = jourAbsolu(lundiDeSemaine(semaine.annee, semaine.semaine));
  const fenetre: Fenetre = { lundi, dimanche: lundi + 6, aujourdhui: jourAbsolu(dateDuJour) };

  const candidates: Candidate[] = [];
  const aucune: readonly InterventionRealisee[] = [];
  const formatees = new Map<number, DateCalendaire>();
  const formater: FormaterJour = (jour) => {
    let date = formatees.get(jour);
    if (date === undefined) formatees.set(jour, (date = dateDepuisJourAbsolu(jour)));
    return date;
  };
  for (const serie of series) {
    if (serie.statut === 'prevue' || serie.statut === 'en_cours') {
      ajouterSerie(serie, realises.series.get(serie.id), realises.interventions?.get(serie.id) ?? aucune, fenetre, formater, candidates);
    }
  }
  for (const campagne of campagnes) {
    if (!realises.campagnes.has(campagne.id)) {
      ajouterCampagne(campagne, fenetre, candidates);
    }
  }
  classer(candidates);
  return candidates.map((c) => c.tache);
}
