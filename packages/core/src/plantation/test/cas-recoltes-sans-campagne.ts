/**
 * T178 — table de cas COMMUNE au serveur (apps/api/src/sync/recoltes-sans-campagne.integration.test.ts)
 * et au téléphone (apps/web/src/ecrans/plantation/recoltes-sans-campagne.test.tsx) : les deux doivent
 * accepter et refuser les mêmes. Données seules, aucune règle ici.
 *
 * La plantation éprouvée : asperges « en 2019 » (2019-01-01, précision année) sur les planches 'A' et
 * 'B'. 'C' est une planche voisine, hors de la plantation. Les récoltes ne disent ni série ni campagne,
 * sauf `serie: true`.
 */
export interface RecolteDeCas {
  readonly date: string;
  readonly planche: 'A' | 'B' | 'C';
  /** 'annulee' : une annulation suit ; `corrigeeAu` : une correction déplace la récolte à ce jour. */
  readonly annulee?: true;
  readonly corrigeeAu?: string;
  /** La récolte d'une série (un autre légume sur la même planche) : pas celle de la pérenne. */
  readonly serie?: true;
  /** Récolte d'une autre ferme qui désigne la même planche. */
  readonly autreFerme?: true;
}

export interface Situation {
  readonly nom: string;
  readonly recoltes: readonly RecolteDeCas[];
  /** Des fraises partagent la planche 'A' depuis le même jour : la récolte garde une culture sans les asperges. */
  readonly partagee?: true;
  /** La plantation est arrachée ce jour-là (date_arrachage et reel_au). */
  readonly arracheeLe?: string;
}

/** Point 1 : la date corrigée de la plantation est-elle acceptée ? */
export interface CasDeDate extends Situation {
  readonly nouvelleDate: string;
  readonly precision: 'annee' | 'jour';
  readonly acceptee: boolean;
}

const r2020: RecolteDeCas = { date: '2020-04-10', planche: 'A' };

export const CAS_DE_DATE: readonly CasDeDate[] = [
  { nom: 'après une récolte sans campagne : refusée', recoltes: [r2020], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: false },
  { nom: 'au lendemain de la récolte : refusée', recoltes: [r2020], nouvelleDate: '2020-04-11', precision: 'jour', acceptee: false },
  { nom: 'le jour même de la récolte : acceptée', recoltes: [r2020], nouvelleDate: '2020-04-10', precision: 'jour', acceptee: true },
  { nom: 'avant la récolte : acceptée', recoltes: [r2020], nouvelleDate: '2020-01-01', precision: 'annee', acceptee: true },
  { nom: 'la plus ancienne de deux récoltes, sur l’autre planche : refusée', recoltes: [{ date: '2022-05-02', planche: 'A' }, { date: '2020-05-02', planche: 'B' }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: false },
  { nom: 'récolte d’une planche voisine : acceptée', recoltes: [{ date: '2020-04-10', planche: 'C' }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
  { nom: 'récolte d’une culture précédente sur la même planche : acceptée', recoltes: [{ date: '2018-04-10', planche: 'A' }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
  { nom: 'récolte annulée : acceptée', recoltes: [{ ...r2020, annulee: true }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
  { nom: 'récolte corrigée à un jour plus tardif : acceptée', recoltes: [{ ...r2020, corrigeeAu: '2022-04-10' }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
  { nom: 'récolte corrigée à un jour plus tôt : refusée', recoltes: [{ date: '2022-04-10', planche: 'A', corrigeeAu: '2020-04-10' }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: false },
  { nom: 'récolte d’une série sur la même planche : acceptée', recoltes: [{ ...r2020, serie: true }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
  { nom: 'récolte d’une autre ferme : acceptée', recoltes: [{ ...r2020, autreFerme: true }], nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
  // Décision du chef après relecture : la récolte garde une culture, elle ne bloque pas (cas-recoltes-decisions.ts).
  { nom: 'planche partagée avec une autre pérenne : la récolte lui reste, acceptée', recoltes: [r2020], partagee: true, nouvelleDate: '2021-01-01', precision: 'annee', acceptee: true },
];

/** Point 2 : la plantation se supprime-t-elle ? */
export interface CasDeSuppression extends Situation {
  readonly supprimable: boolean;
}

export const CAS_DE_SUPPRESSION: readonly CasDeSuppression[] = [
  { nom: 'une récolte sans campagne : non', recoltes: [r2020], supprimable: false },
  { nom: 'récolte le jour de la plantation : non', recoltes: [{ date: '2019-01-01', planche: 'B' }], supprimable: false },
  { nom: 'récolte corrigée, donc toujours en vigueur : non', recoltes: [{ ...r2020, corrigeeAu: '2020-04-12' }], supprimable: false },
  { nom: 'récoltée puis arrachée : non', recoltes: [r2020], arracheeLe: '2021-06-01', supprimable: false },
  { nom: 'aucune récolte : oui', recoltes: [], supprimable: true },
  { nom: 'récolte annulée : oui', recoltes: [{ ...r2020, annulee: true }], supprimable: true },
  { nom: 'récolte d’une planche voisine : oui', recoltes: [{ date: '2020-04-10', planche: 'C' }], supprimable: true },
  { nom: 'récolte d’une culture précédente sur la même planche : oui', recoltes: [{ date: '2018-04-10', planche: 'A' }], supprimable: true },
  { nom: 'récolte après l’arrachage (une autre culture) : oui', recoltes: [{ date: '2022-04-10', planche: 'A' }], arracheeLe: '2021-06-01', supprimable: true },
  { nom: 'récolte d’une série sur la même planche : oui', recoltes: [{ ...r2020, serie: true }], supprimable: true },
  { nom: 'récolte d’une autre ferme : oui', recoltes: [{ ...r2020, autreFerme: true }], supprimable: true },
];
