/**
 * T102, T122a — le balancement des plants, côté fiber : à chaque image, dit l'heure du vent et redemande la suivante tant qu'il dure
 * (./balancement.ts) : seulement pendant un geste ou une animation de caméra et 2 s après (images qui ne sont pas les siennes),
 * jamais page cachée. Ses propres images ne comptent pas pour la qualité.
 */
import { useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef } from 'react';
import { balancementEncore, imageDeBalancement, PAS_BALANCEMENT_MS } from './balancement.ts';

/** À appeler à chaque image : `actif` (des plants à balancer), `souffler` reçoit le temps en secondes. */
export function useBalancement(): (actif: boolean, souffler: (secondes: number) => void) => void {
  const invalider = useThree((s) => s.invalidate);
  const derniereActivite = useRef<number | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (minuteur.current !== null) clearTimeout(minuteur.current);
    },
    [],
  );
  return useCallback(
    (actif, souffler) => {
      const maintenant = performance.now();
      if (!imageDeBalancement.attendue) derniereActivite.current = maintenant;
      if (!actif || !balancementEncore(derniereActivite.current, maintenant, document.hidden)) return;
      souffler(maintenant / 1000);
      minuteur.current ??= setTimeout(() => {
        minuteur.current = null;
        if (!balancementEncore(derniereActivite.current, performance.now(), document.hidden)) return;
        imageDeBalancement.attendue = true;
        invalider();
      }, PAS_BALANCEMENT_MS);
    },
    [invalider],
  );
}
