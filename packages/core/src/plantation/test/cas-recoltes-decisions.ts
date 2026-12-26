/**
 * T178 — suite de ./cas-recoltes-sans-campagne.ts : les décisions du chef, communes au serveur et au téléphone.
 * Même plantation éprouvée (asperges « en 2019 », planches 'A' et 'B'). Données seules.
 *
 *  - Connue par l'année seule, une plantation peut avoir suivi, la même année, une récolte de l'ancienne culture :
 *    cette récolte n'empêche qu'une date d'une année suivante, et rien si l'ancienne culture est connue.
 *  - Suppression, deux espèces sur la planche ce jour-là : dans le doute, refusée.
 */
import type { CasDeDate, CasDeSuppression, Situation } from './cas-recoltes-sans-campagne.ts';

interface Decision {
  /** Des fraises, sur 'A' depuis 2015, arrachées ce jour-là. */
  readonly ancienneArracheeLe?: string;
  /** La récolte est corrigée : même jour, planche 'C'. */
  readonly deplaceeSurC?: true;
}
export type SituationDecidee = Situation & Decision;

const enAvril2019 = [{ date: '2019-04-10', planche: 'A' }] as const;
const enAvril2020 = [{ date: '2020-04-10', planche: 'A' }] as const;

export const DATES_DECIDEES: readonly (CasDeDate & Decision)[] = [
  { nom: 'récolte de l’année de plantation, jour corrigé la même année : acceptée', recoltes: enAvril2019, nouvelleDate: '2019-10-01', precision: 'jour', acceptee: true },
  { nom: 'récolte de l’année de plantation, année suivante : refusée', recoltes: enAvril2019, nouvelleDate: '2020-01-01', precision: 'annee', acceptee: false },
  { nom: 'récolte de l’ancienne culture, arrachée cette année-là : acceptée', recoltes: enAvril2019, ancienneArracheeLe: '2019-06-01', nouvelleDate: '2020-01-01', precision: 'annee', acceptee: true },
  { nom: 'ancienne culture, mais récolte de l’année d’après : refusée', recoltes: enAvril2020, ancienneArracheeLe: '2019-06-01', nouvelleDate: '2021-01-01', precision: 'annee', acceptee: false },
  { nom: 'l’autre culture est restée jusqu’en 2020 : dans le doute, refusée', recoltes: enAvril2019, ancienneArracheeLe: '2020-06-01', nouvelleDate: '2020-01-01', precision: 'annee', acceptee: false },
  { nom: 'récolte corrigée vers une planche voisine : acceptée', recoltes: enAvril2020, deplaceeSurC: true, nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
];

export const SUPPRESSIONS_DECIDEES: readonly (CasDeSuppression & Decision & { readonly doute?: true })[] = [
  { nom: 'deux espèces en place ce jour-là : non, dans le doute', recoltes: enAvril2020, partagee: true, supprimable: false, doute: true },
  { nom: 'récolte de l’année de plantation, ancienne culture arrachée ensuite : non, dans le doute', recoltes: enAvril2019, ancienneArracheeLe: '2019-06-01', supprimable: false, doute: true },
  { nom: 'une seule espèce : non, sans parler de doute', recoltes: enAvril2020, supprimable: false },
  { nom: 'récolte corrigée vers une planche voisine : oui', recoltes: enAvril2020, deplaceeSurC: true, supprimable: true },
];
