/**
 * Le catalogue e-phy pendant la saisie d'un traitement (T76, T79), au formulaire et à la dictée (T143b) : lu à la
 * demande, une fois par session. Un échec n'empêche rien : délai avant récolte à saisir, « Réessayer » relance.
 */
import { useEffect, useRef, useState } from 'react';
import type { CatalogueEphy } from '@planif/core/ephy';
import type { EtatCatalogue } from './regles.ts';

/** Catalogue gardé en mémoire pour la session : une seule lecture ; un échec se retente à l'ouverture suivante. */
let catalogueEnMemoire: Promise<CatalogueEphy> | null = null;

export function chargerCatalogueParDefaut(): Promise<CatalogueEphy> {
  catalogueEnMemoire ??= import('../../ferme/phyto/catalogue.ts')
    .then((m) => m.chargerCatalogueEphy())
    .catch((e: unknown) => {
      catalogueEnMemoire = null;
      throw e;
    });
  return catalogueEnMemoire;
}

/** `besoin` : un produit a un N° AMM ; rien n'est chargé avant. */
export function useCatalogueEphy(besoin: boolean, charger: () => Promise<CatalogueEphy>): { readonly etat: EtatCatalogue; readonly reessayer: () => void } {
  const [etat, setEtat] = useState<EtatCatalogue>({ sorte: 'chargement' });
  /** Numéro de l'essai de chargement : « Réessayer » l'incrémente, rien d'autre ne relance (T79). */
  const [essai, setEssai] = useState(0);
  const charge = useRef(charger);
  useEffect(() => {
    if (!besoin) return undefined;
    let actif = true;
    charge.current().then(
      (c) => {
        if (actif) setEtat({ sorte: 'lu', catalogue: c });
      },
      (e: unknown) => {
        console.warn('Catalogue e-phy indisponible : DAR à saisir pour les produits à N° AMM', e);
        if (actif) setEtat({ sorte: 'echec' });
      },
    );
    return () => {
      actif = false;
    };
  }, [besoin, essai]);
  return {
    etat,
    reessayer: () => {
      setEtat({ sorte: 'chargement' });
      setEssai((n) => n + 1);
    },
  };
}
