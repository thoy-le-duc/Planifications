/**
 * État de récolte d'une occupation à une date (T32e, Q34) : aucune, fruits en formation (avec une
 * maturité de 0 à 1), à récolter, fin de récolte. Déterministe : le jour est un argument, les
 * écarts se comptent en jours entiers (dates calendaires, sans fuseau). Rien n'est inventé sans
 * date : sans début de récolte, `aucune`. La date réelle, si elle est remplie, remplace la prévue.
 *
 * Règles et exemples : en-tête de test/contrat-recolte.ts.
 */
import { ecartEnJours, type DateCalendaire } from '../dates/index.ts';
import type { DateRepere, DatesCroissance, EntreePerenne } from './types.ts';

export type PhaseRecolte = 'aucune' | 'fruits-en-formation' | 'a-recolter' | 'fin-de-recolte';

export interface EtatRecolte {
  readonly phase: PhaseRecolte;
  /** De 0 à 1 : croît linéairement pendant la formation des fruits, vaut 1 ensuite, 0 sans récolte. */
  readonly maturite: number;
  /** T146 : fruits mûrs cueillis, ceux qui restent rougissent (./cueillette.ts). */
  readonly apresCueillette?: true;
}

/** Les quatre phases, dans l'ordre. */
export const PHASES_RECOLTE: readonly PhaseRecolte[] = /* @__PURE__ */ Object.freeze(['aucune', 'fruits-en-formation', 'a-recolter', 'fin-de-recolte'] as const);

/** Durée de la formation des fruits avant le début de récolte (ils grossissent sur ces jours). */
export const JOURS_FORMATION_FRUITS = 28;
/** « Dernières semaines » de la fenêtre de récolte : le feuillage jaunit sur ces jours (au plus : voir `joursAvantLaFin`). */
export const JOURS_FIN_RECOLTE = 14;

const AUCUNE: EtatRecolte = /* @__PURE__ */ Object.freeze({ phase: 'aucune', maturite: 0 });
const A_RECOLTER: EtatRecolte = /* @__PURE__ */ Object.freeze({ phase: 'a-recolter', maturite: 1 });
const FIN: EtatRecolte = /* @__PURE__ */ Object.freeze({ phase: 'fin-de-recolte', maturite: 1 });

const repere = (r: DateRepere): DateCalendaire | null => r.reelle ?? r.prevue;

/**
 * Nombre de jours « à récolter » avant la fin de récolte (T32f) : la fin de récolte commence à
 * max(F − 14, B + ⌈(F − B) / 2⌉), donc jamais avant la moitié de la fenêtre et toujours au moins
 * un jour « à récolter » (de 1 jour à 28 jours : la moitié ; au-delà : les 14 derniers jours).
 */
const joursAvantLaFin = (b: DateCalendaire, f: DateCalendaire): number => {
  const longueur = ecartEnJours(b, f);
  return Math.max(1, longueur - JOURS_FIN_RECOLTE, Math.ceil(longueur / 2));
};

/**
 * Phase pour un début `b` et une fin `f` de récolte (null = inconnue), `jour` supposé dans la vie
 * de la plante. Fin inconnue : à récolter dès `b`, sans fin inventée.
 */
function phase(b: DateCalendaire, f: DateCalendaire | null, jour: DateCalendaire): EtatRecolte {
  const avantDebut = ecartEnJours(jour, b);
  if (avantDebut > 0) {
    if (avantDebut > JOURS_FORMATION_FRUITS) return AUCUNE;
    return { phase: 'fruits-en-formation', maturite: (JOURS_FORMATION_FRUITS - avantDebut) / JOURS_FORMATION_FRUITS };
  }
  if (f !== null && ecartEnJours(b, jour) >= joursAvantLaFin(b, f)) return FIN;
  return A_RECOLTER;
}

/** Culture annuelle (occupation d'une série) : état de récolte au jour `jour`. */
export function recolteA(dates: DatesCroissance, jour: DateCalendaire): EtatRecolte {
  const b = repere(dates.debutRecolte);
  if (b === null) return AUCUNE;
  const m = repere(dates.miseEnPlace);
  if (m !== null && jour < m) return AUCUNE;
  const a = repere(dates.arrachage);
  if (a !== null && jour >= a) return AUCUNE;
  return phase(b, repere(dates.finRecolte), jour);
}

/**
 * La campagne est « en cours » au jour `jour` (T32f) : elle le contient, ou elle commence dans les
 * 28 jours, quelle que soit l'année à laquelle elle est rattachée. Sans date de fin, elle va jusqu'au
 * 31 décembre de son année (rien n'est inventé au-delà). Sans début : jamais.
 */
export const campagneEnCours = (c: EntreePerenne['campagne'], jour: DateCalendaire): boolean =>
  c !== null && c.debutRecolte !== null && ecartEnJours(jour, c.debutRecolte) <= JOURS_FORMATION_FRUITS && (c.finRecolte !== null ? jour < c.finRecolte : jour <= `${String(c.annee)}-12-31`);

/** Pérenne à récolte annuelle (fraise, asperge, kiwi…) : suit la campagne qui contient le jour ou qui commence dans les 28 jours. */
export function recoltePerenneA(entree: EntreePerenne, jour: DateCalendaire): EtatRecolte {
  const { datePlantation, dateArrachage } = entree.plantation;
  const c = entree.campagne;
  // Après la fin de la campagne, la plante n'est plus en récolte (la période est annuelle).
  if (c?.debutRecolte == null || jour < datePlantation || (dateArrachage !== null && jour >= dateArrachage) || !campagneEnCours(c, jour)) return AUCUNE;
  return phase(c.debutRecolte, c.finRecolte, jour);
}

/**
 * Avancement du jaunissement du feuillage (0 à 1) : 0 hors « fin de récolte », puis croissant
 * (positif dès le premier jour de la fin de récolte, 1 à la fin de la fenêtre, puis 1 jusqu'à
 * l'arrachage). Fin de récolte inconnue : jamais de jaunissement (rien n'est inventé).
 */
function avancementJaunissement(debut: DateCalendaire | null, fin: DateCalendaire | null, jour: DateCalendaire): number {
  if (fin === null || debut === null) return 0;
  const avant = joursAvantLaFin(debut, fin);
  // Fin avant début (données incohérentes) : le dénominateur peut être nul ou négatif, le résultat reste dans [0, 1].
  return Math.min(1, Math.max(0, (ecartEnJours(debut, jour) - avant + 1) / Math.max(1, ecartEnJours(debut, fin) - avant + 1)));
}

/** Jaunissement d'une culture annuelle au jour `jour` (0 hors « fin de récolte »). */
export function jaunissementA(dates: DatesCroissance, jour: DateCalendaire): number {
  return recolteA(dates, jour).phase === 'fin-de-recolte' ? avancementJaunissement(repere(dates.debutRecolte), repere(dates.finRecolte), jour) : 0;
}

/** Jaunissement d'une pérenne à récolte annuelle au jour `jour` (0 hors « fin de récolte »). */
export function jaunissementPerenneA(entree: EntreePerenne, jour: DateCalendaire): number {
  return recoltePerenneA(entree, jour).phase === 'fin-de-recolte' ? avancementJaunissement(entree.campagne?.debutRecolte ?? null, entree.campagne?.finRecolte ?? null, jour) : 0;
}
