/**
 * T111 : les arbres, les bassins et les cours de la ferme dans la scène fiber. Deux maillages fusionnés au plus (./formes-arbres.ts), donc
 * deux appels de dessin de plus ; aucun pour une ferme sans décor. « Champ » (téléphone) : silhouettes très basses, sans ombre ; « Belle » :
 * silhouettes complètes et ombre portée. Rien ne bouge : la géométrie n'est refaite que si le décor ou la qualité change.
 *
 * Chargé avec la ferme animée (./ferme-animee.ts), après la première image : le morceau de la vue garde son poids.
 */
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, type ReactElement } from 'react';
import type { BufferGeometry } from 'three';
import { fusionnerArbres, fusionnerSurfaces } from './formes-arbres.ts';
import type { Scene } from './scene.ts';

type Decor = Pick<Scene, 'arbres' | 'surfaces'>;

/** Appels de dessin du décor (sans ombre portée) : un pour les arbres, un pour les surfaces. */
export const appelsDecor = (s: Decor): number => ((s.arbres?.length ?? 0) > 0 ? 1 : 0) + ((s.surfaces?.length ?? 0) > 0 ? 1 : 0);

/** Écrit un attribut `data-*` de la toile, lu par les tests. */
function ecrireDonnee(el: HTMLElement, cle: string, n: number): void {
  el.dataset[cle] = String(n);
}

function Maillage({ geometrie, belle, ombre }: { readonly geometrie: BufferGeometry; readonly belle: boolean; readonly ombre: boolean }): ReactElement {
  useEffect(
    () => () => {
      geometrie.dispose();
    },
    [geometrie],
  );
  return (
    <mesh geometry={geometrie} frustumCulled={false} castShadow={belle && ombre} receiveShadow={belle}>
      <meshLambertMaterial vertexColors />
    </mesh>
  );
}

export function Decor3d({ scene, belle }: { readonly scene: Decor; readonly belle: boolean }): ReactElement {
  const { arbres, surfaces } = scene;
  const toile = useThree((s) => s.gl.domElement);
  const invalider = useThree((s) => s.invalidate);
  const foret = useMemo(() => (arbres === undefined || arbres.length === 0 ? null : fusionnerArbres(arbres, !belle)), [arbres, belle]);
  const sols = useMemo(() => (surfaces === undefined || surfaces.length === 0 ? null : fusionnerSurfaces(surfaces)), [surfaces]);
  useLayoutEffect(() => {
    // Ce qui est dessiné, lu par les tests.
    ecrireDonnee(toile, 'arbres', arbres?.length ?? 0);
    ecrireDonnee(toile, 'surfaces', surfaces?.length ?? 0);
    invalider();
  }, [toile, invalider, arbres, surfaces, belle]);
  return (
    <>
      {sols !== null && <Maillage geometrie={sols} belle={belle} ombre={false} />}
      {foret !== null && <Maillage geometrie={foret} belle={belle} ombre />}
    </>
  );
}
