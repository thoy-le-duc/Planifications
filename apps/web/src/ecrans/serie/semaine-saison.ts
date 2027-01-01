/**
 * T190 — la semaine proposée d'office se range toujours dans la saison qui couvre aujourd'hui, ou dans la saison
 * affichée. Une série va dans la saison qui contient sa mise en place (./calculs.ts) : le lundi de la semaine
 * proposée ne doit donc pas précéder le début de cette saison. Tout part des dates des saisons.
 */
import { ajouterJours, type DateCalendaire } from '@planif/core';
import { semaineDansLaSaison } from '../../ui/semaine-dans-la-saison.ts';
import { lundiDe, semaineDe } from './calculs.ts';

export { semaineDansLaSaison };

interface Saison {
  readonly id: string;
  readonly debut: string;
  readonly fin: string;
}

const couvre = (s: Saison, date: string): boolean => s.debut <= date && date <= s.fin;
const suivante = (date: string): string => semaineDe(ajouterJours(date as DateCalendaire, 7));

/** Semaine proposée à une nouvelle série : celle du jour, sinon la première qui se range où on l'attend. */
export function semaineProposee(saisons: readonly Saison[], jour: string, saisonId: string | undefined): string {
  const affichee = saisonId === undefined ? undefined : saisons.find((s) => s.id === saisonId);
  // Une autre saison est affichée : son début.
  if (affichee !== undefined && !couvre(affichee, jour)) return semaineDansLaSaison(semaineDe(affichee.debut), affichee.debut);
  const semaine = semaineDe(jour);
  const lundi = lundiDe(semaine);
  if (lundi === null) return semaine;
  const duJour = affichee === undefined ? saisons.filter((s) => couvre(s, jour)) : [affichee];
  if (duJour.length > 0) return duJour.some((s) => couvre(s, lundi)) ? semaine : suivante(jour);
  // Aucune saison pour aujourd'hui : jamais la semaine à cheval qui rangerait la série dans la saison finie.
  return saisons.some((s) => s.fin < jour && couvre(s, lundi)) ? suivante(jour) : semaine;
}
