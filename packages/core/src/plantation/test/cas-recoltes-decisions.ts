/**
 * T178 — suite de ./cas-recoltes-sans-campagne.ts : la règle du chef (2026-12-26, après relecture), commune au
 * serveur et au téléphone. Après le geste, chaque récolte en vigueur doit encore avoir une culture : elle bloque si
 * l'une de ses planches n'aurait plus aucune pérenne ce jour-là ; si une voisine y était, elle lui reste. Dates seules,
 * ni horloge ni date de saisie. Remplace « dans le doute, refusée », qui coinçait le maraîcher avec une plantation
 * saisie par erreur.
 *
 * Même plantation éprouvée : asperges « en 2019 », ou `plantee` au jour près, planches 'A' et 'B'. Données seules.
 */
import type { CasDeDate, CasDeSuppression, Situation } from './cas-recoltes-sans-campagne.ts';

interface Decision {
  readonly plantee?: string;
  /** Des fraises sur 'A' : plantées, et arrachées (null : encore en place). */
  readonly fraises?: { readonly du: string; readonly au: string | null };
  /** La récolte est corrigée : même jour, planche 'C'. */
  readonly deplaceeSurC?: true;
  /** Chaque récolte porte aussi sur la planche 'B'. */
  readonly aussiSurB?: true;
}
export type SituationDecidee = Situation & Decision;

const mai2019 = [{ date: '2019-05-10', planche: 'A' }] as const;
const mai2020 = [{ date: '2020-05-10', planche: 'A' }] as const;
/** Des fraises arrachées le 1er juin 2019, récoltées le 10 mai : les asperges ont suivi. */
const avant = { du: '2015-03-01', au: '2019-06-01' } as const;

export const DATES_DECIDEES: readonly (CasDeDate & Decision)[] = [
  { nom: 'd : seule sur la planche, plantation redatée après la récolte, même année : refusée', recoltes: mai2019, nouvelleDate: '2019-12-01', precision: 'jour', acceptee: false },
  { nom: 'seule, année suivante : refusée', recoltes: mai2019, nouvelleDate: '2020-01-01', precision: 'annee', acceptee: false },
  { nom: 'a : la récolte des fraises d’avant leur reste : acceptée', recoltes: mai2019, fraises: avant, nouvelleDate: '2019-07-01', precision: 'jour', acceptee: true },
  { nom: 'fraises arrachées avant la récolte : refusée', recoltes: mai2020, fraises: avant, nouvelleDate: '2021-01-01', precision: 'annee', acceptee: false },
  { nom: 'b : corrigée par erreur bien trop tôt, vieille récolte de fraises : recorrigée', recoltes: mai2020, fraises: { du: '2015-03-01', au: '2023-06-01' }, nouvelleDate: '2023-07-01', precision: 'jour', acceptee: true },
  { nom: 'récolte sur deux planches, les fraises sur une seule : refusée', recoltes: mai2019, fraises: avant, aussiSurB: true, nouvelleDate: '2019-07-01', precision: 'jour', acceptee: false },
  { nom: 'récolte corrigée vers une planche voisine : acceptée', recoltes: mai2020, deplaceeSurC: true, nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
];

/** `garde` : la récolte reste aux fraises, et l'écran le dit. */
export const SUPPRESSIONS_DECIDEES: readonly (CasDeSuppression & Decision & { readonly garde?: true })[] = [
  { nom: 'a : saisie par erreur « en 2019 » sur les fraises : oui', recoltes: mai2019, fraises: avant, supprimable: true, garde: true },
  { nom: 'a : saisie par erreur au 1er mai 2019 sur les fraises : oui', recoltes: mai2019, plantee: '2019-05-01', fraises: avant, supprimable: true, garde: true },
  { nom: 'b : corrigée par erreur bien trop tôt, vieille récolte de fraises : oui', recoltes: mai2020, fraises: { du: '2015-03-01', au: '2023-06-01' }, supprimable: true, garde: true },
  { nom: 'deux cultures toujours en place : oui, la récolte reste à l’autre', recoltes: mai2020, fraises: { du: '2015-03-01', au: null }, supprimable: true, garde: true },
  { nom: 'récolte sur deux planches, les fraises sur une seule : non', recoltes: mai2020, fraises: { du: '2015-03-01', au: null }, aussiSurB: true, supprimable: false },
  { nom: 'fraises arrachées avant la récolte : non', recoltes: mai2020, fraises: avant, supprimable: false },
  { nom: 'récolte corrigée vers une planche voisine : oui', recoltes: mai2020, deplaceeSurC: true, supprimable: true },
];
