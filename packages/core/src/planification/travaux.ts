/**
 * Travaux prévus d'un itinéraire (T22) : leurs dates dans une série, leur temps estimé, la
 * charge d'une semaine, et l'instantané qu'une série fige. Fonctions pures, arithmétique en
 * jours absolus (`dates/`), sans objet `Date`. Contrat : ./test/contrat-travaux.ts.
 */
import { dateDepuisJourAbsolu, jourAbsolu } from '../dates/index.ts';
import type { DateCalendaire } from '../dates/index.ts';
import { verifierExhaustif } from '../domaine/index.ts';
import type { Itineraire, ParametresItineraire, RepereTravail, TailleSerie, TempsEstime, TravailPrevu } from '../domaine/index.ts';
import { PLAFONDS_TRAVAUX } from '../saisies/travaux.ts';
import type { DatesSerie, EtapeSerie } from './dates-serie.ts';
import type { TacheSemainier } from './semainier.ts';

/** Étape de la série que désigne un repère. */
export function etapeDuRepere(repere: RepereTravail): EtapeSerie {
  switch (repere) {
    case 'semis_pepiniere':
      return 'semisPepiniere';
    case 'mise_en_place':
      return 'miseEnPlace';
    case 'debut_recolte':
      return 'debutRecolte';
    case 'fin_recolte':
      return 'finRecolte';
    default:
      return verifierExhaustif(repere);
  }
}

/**
 * Occurrences d'un travail, sans les énumérer : les jours absolus `debut + k × pas`, pour k de 0
 * à `nombre − 1`.
 */
export interface SuiteTravail {
  readonly debut: number;
  readonly pas: number;
  readonly nombre: number;
}

/**
 * Suite des occurrences d'un travail : repère + décalage, puis tous les N jours tant que la date
 * ne dépasse pas le repère de fin (compris), au plus `PLAFONDS_TRAVAUX.occurrences` (les
 * premières, sans erreur). `jourEtape` donne le jour absolu d'une étape de la série ; repère
 * absent (semis pépinière d'un semis direct) : `null`, aucune occurrence.
 */
export function suiteTravail(travail: TravailPrevu, jourEtape: (etape: EtapeSerie) => number | undefined): SuiteTravail | null {
  const repere = jourEtape(etapeDuRepere(travail.repere));
  if (repere === undefined) return null;
  const debut = repere + travail.decalageJours;
  const repetition = travail.repetition;
  if (repetition === null) return { debut, pas: 1, nombre: 1 };
  const jourFin = jourEtape(etapeDuRepere(repetition.repereFin));
  const pas = repetition.tousLesJours;
  // Filet : une période non entière ou nulle (donnée non validée) ne donne rien.
  if (jourFin === undefined || !Number.isSafeInteger(pas) || pas < 1) return null;
  if (!(debut <= jourFin)) return null;
  return { debut, pas, nombre: Math.min(Math.floor((jourFin - debut) / pas) + 1, PLAFONDS_TRAVAUX.occurrences) };
}

/** Jours absolus des occurrences d'un travail dans une série, croissants (voir `suiteTravail`). */
export function joursTravailPrevu(travail: TravailPrevu, dates: DatesSerie): readonly number[] {
  const suite = suiteTravail(travail, (etape) => {
    const date = dates[etape];
    return date === undefined ? undefined : jourAbsolu(date);
  });
  if (suite === null) return [];
  return Array.from({ length: suite.nombre }, (_, k) => suite.debut + k * suite.pas);
}

/** Dates des occurrences d'un travail prévu dans une série, croissantes. */
export function datesTravailPrevu(travail: TravailPrevu, dates: DatesSerie): readonly DateCalendaire[] {
  return joursTravailPrevu(travail, dates).map(dateDepuisJourAbsolu);
}

/**
 * Temps estimé d'un travail pour une série, en minutes entières (arrondi à la plus proche, demi
 * vers le haut) : par 100 m, au prorata de la longueur (série en plants : `null`) ; par planche,
 * par emplacement distinct (aucun : `null`).
 */
export function tempsEstimeMinutes(
  temps: TempsEstime | null,
  serie: { readonly taille: TailleSerie; readonly nombreEmplacements: number },
): number | null {
  if (temps === null) return null;
  if (temps.par === 'planche') return serie.nombreEmplacements > 0 ? temps.minutes * serie.nombreEmplacements : null;
  if (serie.taille.unite !== 'longueur') return null;
  // minutes × longueur en millionièmes entiers (la longueur a au plus quelques décimales), puis
  // division entière par 100 m : 29 × 50 / 100 = 14,5 → 15, jamais 14,4999… → 14.
  const produit = Math.round(temps.minutes * serie.taille.longueurM * 1e6);
  return Math.floor((produit + 50e6) / 100e6);
}

/**
 * Charge d'une liste de tâches du semainier (retards compris) : la somme des temps estimés
 * connus de ses travaux prévus, en minutes.
 */
export function chargeSemaine(taches: readonly TacheSemainier[]): number {
  let total = 0;
  for (const t of taches) {
    if (t.etape === 'travail' && t.tempsEstimeMinutes !== null) total += t.tempsEstimeMinutes;
  }
  return total;
}

/** Clés de l'identité d'un itinéraire : elles ne font pas partie de l'instantané. */
const IDENTITE = new Set(['id', 'fermeId', 'especeId', 'varieteId', 'nom', 'supprimeLe']);

/**
 * Instantané d'un itinéraire : ses paramètres (travaux prévus compris), sans son identité, en
 * copie profonde. C'est ce que `serie.parametres` fige : modifier l'itinéraire ensuite ne change
 * jamais une série existante.
 */
export function instantaneItineraire(itineraire: Itineraire): ParametresItineraire {
  const parametres = Object.fromEntries(Object.entries(itineraire).filter(([cle]) => !IDENTITE.has(cle)));
  return JSON.parse(JSON.stringify(parametres)) as ParametresItineraire;
}
