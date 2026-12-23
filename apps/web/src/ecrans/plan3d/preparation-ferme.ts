/**
 * T135 — préparer la ferme animée (trajets, éclairages) sans bloquer l'écran : le calcul avance pendant les temps libres du navigateur, par
 * tranches courtes, et s'arrête si la vue se ferme. Pur : ni React ni three. Contrat : ./preparation-ferme.test.ts.
 */
import { etapesCirculation, type Circulation, type EntreeCirculation } from './circulation.ts';
import { genererEclairages, type Eclairages } from './eclairages.ts';

/** Demande un temps libre ; rend de quoi y renoncer. */
export type AuRepos = (travail: () => void) => () => void;

/** Durée (ms) au-delà de laquelle une tranche rend la main : quatre fois plus sur un téléphone lent, encore sous les 50 ms. */
export const TRANCHE_MS = 5;

/** Avance `travail` jusqu'au bout, une tranche par temps libre, puis donne son résultat à `suite` ; rend de quoi l'arrêter. */
export function parTranches<T>(travail: Generator<undefined, T>, auRepos: AuRepos, suite: (resultat: T) => void): () => void {
  let actif = true;
  const tranche = (): void => {
    if (!actif) return;
    const debut = performance.now();
    do {
      const pas = travail.next();
      if (pas.done === true) {
        actif = false;
        suite(pas.value);
        return;
      }
    } while (performance.now() - debut < TRANCHE_MS);
    renoncer = auRepos(tranche);
  };
  let renoncer = auRepos(tranche);
  return () => {
    if (!actif) return;
    actif = false;
    renoncer();
    travail.return(undefined as never);
  };
}

export interface FermeVivante {
  /** Ce qui la détermine (`cleCirculation`) : elle ne vaut que pour cette ferme-là. */
  readonly cle: string;
  readonly circulation: Circulation;
  readonly eclairages: Eclairages;
}

function* etapesFerme(entree: EntreeCirculation, graine: string, cle: string): Generator<undefined, FermeVivante> {
  const eclairages = genererEclairages(entree);
  yield;
  return { cle, circulation: yield* etapesCirculation(entree, graine), eclairages };
}

/** Les trajets et les éclairages d'une ferme, préparés par tranches ; rend de quoi arrêter. */
export const preparerFerme = (entree: EntreeCirculation, graine: string, cle: string, auRepos: AuRepos, suite: (f: FermeVivante) => void): (() => void) => parTranches(etapesFerme(entree, graine, cle), auRepos, suite);
