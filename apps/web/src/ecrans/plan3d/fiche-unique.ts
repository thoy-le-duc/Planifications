/**
 * T119 (relecture) — une seule fiche à la fois dans la 3D : celle qui s'ouvre (planche, serre,
 * vanne) le dit, les autres se ferment ; le panneau des travaux déplié se replie de même. Un
 * événement de la fenêtre : les morceaux chargés à la demande ne se connaissent pas, et le morceau
 * 3D n'en porte rien.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';

export type QuiSOuvre = 'planche' | 'vanne' | 'abri' | 'travaux';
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
