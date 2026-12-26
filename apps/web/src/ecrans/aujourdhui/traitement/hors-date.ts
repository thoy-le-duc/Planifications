/**
 * T185 — le jour du traitement change dans le formulaire : pourquoi une culture cochée n'était pas en place ce jour-là.
 * Une culture est en place d'un seul tenant : avant le jour où on l'a vue, elle n'est pas encore plantée ; après, la
 * série dit elle-même ce qui lui est arrivé (arrachée, ou finie depuis trop longtemps).
 */
import type { Id } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { basesEnPlace, lireJourneeDeSeries, seriesProposees } from '../calculs.ts';
import type { CultureEnPlace } from './donnees.ts';

export interface CultureVue {
  readonly culture: CultureEnPlace;
  /** Un jour où la liste la proposait. */
  readonly vueLe: string;
}

/** La même culture d'un jour à l'autre : une pérenne change de campagne avec l'année, pas de plantation. */
export const cleDe = (c: CultureEnPlace): string => c.plantationId ?? c.cibleId;

/** Par culture (`cleDe`), ce qu'il faut en dire. */
export async function raisonsHorsDate(porte: PorteDonnees, fermeId: string, jour: string, absentes: readonly CultureVue[]): Promise<ReadonlyMap<string, string>> {
  const serieDe = ({ culture: c, vueLe }: CultureVue) => (jour > vueLe && c.cible?.sorte === 'serie' ? c.cible.serieId : null);
  const series = absentes.flatMap((a) => serieDe(a) ?? []);
  const journee = series.length === 0 ? null : await lireJourneeDeSeries(porte, fermeId, jour, series);
  const realises = journee === null ? undefined : basesEnPlace.get(journee)?.realises.series;
  const oubliees = new Set<Id<'Serie'>>(journee === null ? [] : seriesProposees(journee).oubliees.map((e) => e.s.id));
  const raison = (a: CultureVue): string => {
    const serie = serieDe(a);
    if (serie !== null) return realises?.get(serie)?.finRecolte !== undefined ? 'déjà arrachée ce jour-là' : oubliees.has(serie) ? 'finie depuis plus d’un an ce jour-là' : 'plus en place ce jour-là';
    // Sans planche, une pérenne ne se traite que par sa campagne de l'année.
    if (a.culture.plantationId !== null && a.culture.emplacements.length === 0 && jour.slice(0, 4) !== a.vueLe.slice(0, 4)) return 'sans planche ni campagne cette année-là';
    return jour < a.vueLe ? 'pas encore plantée ce jour-là' : 'déjà arrachée ce jour-là';
  };
  return new Map(absentes.map((a) => [cleDe(a.culture), raison(a)]));
}
