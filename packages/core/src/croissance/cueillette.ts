/**
 * T146 — ce que les récoltes saisies changent aux fruits : juste après une cueillette les fruits
 * mûrs ont disparu (des verts et des fleurs restent), et ils rougissent de nouveau en quelques
 * jours. Pur, en jours entiers, dates AAAA-MM-JJ ; sans saisie, l'état calculé est rendu tel quel.
 */
import { ajouterJours, ecartEnJours, lundiDeSemaine, semaineIso, type DateCalendaire } from '../dates/index.ts';
import { JOURS_FORMATION_FRUITS, type EtatRecolte } from './recolte.ts';

/** Jours, après une cueillette, pour que des fruits soient de nouveau mûrs (durée prudente, fraise). */
export const JOURS_POUR_ROUGIR = 4;

/**
 * La période de récolte (début, fin) d'après les dates prévues et les récoltes saisies. La première
 * récolte avance le début, de JOURS_FORMATION_FRUITS au plus, et ne le recule jamais (une saisie
 * commencée tard ne réécrit pas les semaines passées). Récoltée après la fin prévue : rouge jusqu'au
 * dernier jour récolté plus les jours de rougissement, puis la fin normale (la fin est exclue).
 */
export function bornesCueillies(
  debutPrevu: DateCalendaire | null,
  finPrevue: DateCalendaire | null,
  cueillettes: readonly DateCalendaire[],
): { readonly debut: DateCalendaire | null; readonly fin: DateCalendaire | null } {
  const triees = [...cueillettes].sort();
  const premiere = triees[0];
  const derniere = triees[triees.length - 1];
  if (premiere === undefined || derniere === undefined) return { debut: debutPrevu, fin: finPrevue };
  const auPlusTot = debutPrevu === null ? premiere : ajouterJours(debutPrevu, -JOURS_FORMATION_FRUITS);
  const avancee = premiere > auPlusTot ? premiere : auPlusTot;
  return {
    debut: debutPrevu === null || avancee < debutPrevu ? avancee : debutPrevu,
    fin: finPrevue !== null && derniere >= finPrevue ? ajouterJours(derniere, JOURS_POUR_ROUGIR + 1) : finPrevue,
  };
}

/** T178 : sans campagne, jours pendant lesquels une récolte tient la planche « à récolter ». */
export const JOURS_SAISON_OUVERTE = 14;

/** Une saison de récolte ouverte par les récoltes elles-mêmes, faute de campagne ; la fin est exclue. */
export interface SaisonCueillie {
  readonly debut: DateCalendaire;
  readonly fin: DateCalendaire;
  readonly cueillettes: readonly DateCalendaire[];
}

/**
 * T178 — les saisons d'une pérenne récoltée sans campagne : la première récolte ouvre la sienne (dès le lundi
 * de sa semaine, la vue 3D se lit à la semaine), chaque suivante la prolonge, et elle se ferme
 * JOURS_SAISON_OUVERTE jours après la dernière.
 */
export function saisonsCueillies(cueillettes: readonly DateCalendaire[]): readonly SaisonCueillie[] {
  const saisons: SaisonCueillie[] = [];
  for (const date of [...cueillettes].sort()) {
    const fin = ajouterJours(date, JOURS_SAISON_OUVERTE);
    const ouverte = saisons.at(-1);
    if (ouverte !== undefined && date <= ouverte.fin) saisons[saisons.length - 1] = { debut: ouverte.debut, fin, cueillettes: [...ouverte.cueillettes, date] };
    else {
      const { annee, semaine } = semaineIso(date);
      saisons.push({ debut: lundiDeSemaine(annee, semaine), fin, cueillettes: [date] });
    }
  }
  return saisons;
}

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
