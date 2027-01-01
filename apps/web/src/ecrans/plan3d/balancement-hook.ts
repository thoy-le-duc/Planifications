/**
 * T102, T122a — le balancement des plants, côté fiber : à chaque image, dit l'heure du vent et redemande la suivante tant qu'il dure
 * (./balancement.ts) : seulement pendant un geste ou une animation de caméra et 2 s après (images qui ne sont pas les siennes),
 * jamais page cachée. Ses propres images ne comptent pas pour la qualité. T180 : il n'en demande pas tant que la carte graphique n'a
 * pas fini la précédente (./image-en-vol.ts).
 */
import { useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { balancementEncore, imageDeBalancement, PAS_BALANCEMENT_MS } from './balancement.ts';
import { REPRISE_MS, suiviImage } from './image-en-vol.ts';

/** À appeler à chaque image : `actif` (des plants à balancer), `souffler` reçoit le temps en secondes. */
export function useBalancement(): (actif: boolean, souffler: (secondes: number) => void) => void {
  const invalider = useThree((s) => s.invalidate);
  const rendu = useThree((s) => s.gl);
  const suivi = useMemo(() => suiviImage(rendu), [rendu]);
  const derniereActivite = useRef<number | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (minuteur.current !== null) clearTimeout(minuteur.current);
      // Sinon, l'effet relancé (toile refaite) croirait une image encore prévue et n'en prévoirait plus aucune.
      minuteur.current = null;
      suivi.oublier();
    },
    [suivi],
  );
  return useCallback(
    (actif, souffler) => {
      const maintenant = performance.now();
      if (!imageDeBalancement.attendue) derniereActivite.current = maintenant;
      if (!actif || !balancementEncore(derniereActivite.current, maintenant, document.hidden)) return;
      souffler(maintenant / 1000);
      suivi.suivre();
      const suivante = (): void => {
        minuteur.current = null;
        if (!balancementEncore(derniereActivite.current, performance.now(), document.hidden)) return;
        if (suivi.retenue()) {
          minuteur.current = setTimeout(suivante, REPRISE_MS);
          return;
        }
        imageDeBalancement.attendue = true;
        invalider();
      };
      minuteur.current ??= setTimeout(suivante, PAS_BALANCEMENT_MS);
    },
    [invalider, suivi],
  );
}
