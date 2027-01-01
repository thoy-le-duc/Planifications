/** T195 : un produit retiré se signale d'après le catalogue déjà lu, sans jamais le charger. */
import { expect, it, vi } from 'vitest';
import type { CatalogueEphy, ProduitEphy } from '@planif/core/ephy';
import { chargerCatalogueEphy } from './catalogue.ts';
import { catalogueDejaCharge, mentionRetrait, produitRetire } from './retrait.ts';

const produit = (amm: string, retireLe: string | null, retire = retireLe !== null): ProduitEphy => ({ amm, nom: amm, autresNoms: [], substances: [], bio: false, retire, retireLe, usages: [] });
const CATALOGUE: CatalogueEphy = { format: 1, source: 's', licence: 'l', dateBase: '2026-10-14', produits: [produit('1', null), produit('2', '2026-06-15'), produit('3', null, true)] };

it('retiré avec sa date, sans date, autorisé, inconnu, sans AMM', () => {
  const dit = (amm: string) => {
    const p = produitRetire(CATALOGUE, amm);
    return p === null ? null : mentionRetrait(p);
  };
  expect(['1', ' 2 ', '3', '9', ''].map(dit)).toEqual([null, 'retiré le 15/06/2026', 'retiré', null, null]);
  expect(produitRetire(null, '2')).toBeNull();
});

it('le catalogue n’est connu qu’une fois lu par un autre usage', async () => {
  const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(CATALOGUE))));
  expect(catalogueDejaCharge()).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  await chargerCatalogueEphy({ fetch, caches: undefined });
  expect(catalogueDejaCharge()).toEqual(CATALOGUE);
});
