/**
 * T119 (relecture) — une seule fiche à la fois dans la 3D : celle qui s'ouvre (planche, serre,
 * vanne) le dit, les autres se ferment ; le panneau des travaux déplié se replie de même. Un
 * événement de la fenêtre : les morceaux chargés à la demande ne se connaissent pas, et le morceau
 * 3D n'en porte rien.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';

export type QuiSOuvre = 'planche' | 'vanne' | 'abri' | 'travaux' | 'prevoir';
const EVENEMENT = 'planif:fiche-3d';

export function useFicheUnique(qui: QuiSOuvre, ouverte: boolean, fermer: () => void): void {
  const fermeture = useRef(fermer);
  useLayoutEffect(() => {
    fermeture.current = fermer;
  });
  useEffect(() => {
    const surOuverture = (e: Event) => {
      if ((e as CustomEvent<QuiSOuvre>).detail !== qui) fermeture.current();
    };
    window.addEventListener(EVENEMENT, surOuverture);
    return () => {
      window.removeEventListener(EVENEMENT, surOuverture);
    };
  }, [qui]);
  useEffect(() => {
    if (ouverte) window.dispatchEvent(new CustomEvent(EVENEMENT, { detail: qui }));
  }, [qui, ouverte]);
}

/** T131 : un panneau qui s'ouvre sans être fermé par les fiches (« À prévoir ») les ferme, dans le geste même qui l'ouvre. */
export const annoncerFiche = (qui: QuiSOuvre): boolean => window.dispatchEvent(new CustomEvent(EVENEMENT, { detail: qui }));

/** T122c : « Voir de près » demandé depuis la fiche d'une serre (sa zone), reçu par ./ChoixPlanche.tsx. */
const EVENEMENT_VOIR = 'planif:voir-de-pres-3d';

export const voirZoneDePres = (zoneId: string): boolean => window.dispatchEvent(new CustomEvent(EVENEMENT_VOIR, { detail: zoneId }));

export function useVoirDePres(voir: (zoneId: string) => void): void {
  const dernier = useRef(voir);
  useLayoutEffect(() => {
    dernier.current = voir;
  });
  useEffect(() => {
    const surDemande = (e: Event) => {
      dernier.current((e as CustomEvent<string>).detail);
    };
    window.addEventListener(EVENEMENT_VOIR, surDemande);
    return () => {
      window.removeEventListener(EVENEMENT_VOIR, surDemande);
    };
  }, []);
}
