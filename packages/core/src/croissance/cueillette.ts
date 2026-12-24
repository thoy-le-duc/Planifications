/**
 * T146 — ce que les récoltes saisies changent aux fruits : juste après une cueillette les fruits
 * mûrs ont disparu (des verts et des fleurs restent), et ils rougissent de nouveau en quelques
 * jours. Pur, en jours entiers, dates AAAA-MM-JJ ; sans saisie, l'état calculé est rendu tel quel.
 */
import { ajouterJours, ecartEnJours, type DateCalendaire } from '../dates/index.ts';
import type { EtatRecolte } from './recolte.ts';

/** Jours, après une cueillette, pour que des fruits soient de nouveau mûrs (durée prudente, fraise). */
export const JOURS_POUR_ROUGIR = 4;

/** Le jour auquel on regarde les fruits de la semaine du lundi `lundi` : aujourd'hui dans la semaine en cours, sinon son dimanche. */
export function jourDeCueillette(lundi: DateCalendaire, aujourdhui?: DateCalendaire): DateCalendaire {
  const dimanche = ajouterJours(lundi, 6);
  return aujourdhui !== undefined && aujourdhui >= lundi && aujourdhui <= dimanche ? aujourdhui : dimanche;
}

/**
 * L'état des fruits de la semaine du lundi `lundi`. `etatAu` : l'état sans cueillette à un jour ;
 * `cueillettes` : les dates des récoltes saisies (ordre quelconque) ; `rougit` : la culture se
 * cueille par passages (la fraise). Sans cueillette jusqu'au jour regardé : l'état du lundi.
 */
export function recolteCueillie(etatAu: (jour: DateCalendaire) => EtatRecolte, cueillettes: readonly DateCalendaire[], lundi: DateCalendaire, aujourdhui: DateCalendaire | undefined, rougit: boolean): EtatRecolte {
  if (!rougit) return etatAu(lundi);
  const jour = jourDeCueillette(lundi, aujourdhui);
  const derniere = cueillettes.reduce<DateCalendaire | null>((d, c) => (c <= jour && (d === null || c > d) ? c : d), null);
  if (derniere === null) return etatAu(lundi);
  const etat = etatAu(jour);
  if (etat.phase !== 'a-recolter' && etat.phase !== 'fin-de-recolte') return etat;
  const depuis = ecartEnJours(derniere, jour);
  return depuis >= JOURS_POUR_ROUGIR ? etat : { phase: 'fruits-en-formation', maturite: depuis / JOURS_POUR_ROUGIR, apresCueillette: true };
}
