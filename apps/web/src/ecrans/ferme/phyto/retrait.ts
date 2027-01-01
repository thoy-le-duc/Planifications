/**
 * Un produit dont l'autorisation est retirée, d'après le catalogue e-phy (T53, T195) : le dire, avec sa
 * date. Ne charge jamais le catalogue : celui que la session a déjà lu, ou rien.
 */
import type { CatalogueEphy, ProduitEphy } from '@planif/core/ephy';

/** Le dernier catalogue lu dans cette session. */
let lu: CatalogueEphy | null = null;

export function retenirCatalogue(catalogue: CatalogueEphy): void {
  lu = catalogue;
}

/** T195 : le catalogue s'il est déjà là, sans jamais le charger ; null sinon. */
export const catalogueDejaCharge = (): CatalogueEphy | null => lu;

/** 'AAAA-MM-JJ' → 'JJ/MM/AAAA'. */
export const dateFr = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** « 25/09 », avec l'année à partir d'un an. */
export const dateCourte = (iso: string, aujourdhui: string): string => (iso > `${String(Number(aujourdhui.slice(0, 4)) - 1)}${aujourdhui.slice(4)}` ? dateFr(iso).slice(0, 5) : dateFr(iso));

export const mentionRetrait = (p: Pick<ProduitEphy, 'retireLe'>): string => (p.retireLe === null ? 'retiré' : `retiré le ${dateFr(p.retireLe)}`);

const retires = new WeakMap<CatalogueEphy, ReadonlyMap<string, ProduitEphy>>();

/** T195 : le produit du catalogue si son autorisation est retirée, d'après le N° AMM de la fiche ; sinon null. */
export function produitRetire(catalogue: CatalogueEphy | null, amm: string): ProduitEphy | null {
  if (catalogue === null || amm.trim() === '') return null;
  let parAmm = retires.get(catalogue);
  if (parAmm === undefined) {
    parAmm = new Map(catalogue.produits.filter((p) => p.retire).map((p) => [p.amm.trim(), p]));
    retires.set(catalogue, parAmm);
  }
  return parAmm.get(amm.trim()) ?? null;
}
