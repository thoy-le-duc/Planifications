/**
 * T122a — les cultures au naturel, côté fiber (calque « Familles » décoché) : le couvert de toute la ferme, les plants proches et
 * leur palissage (./rendu-cultures.ts), et les balises « à récolter » de T32e (./plants-rendu.ts). Aucun calcul de croissance ici.
 * Rendu à la demande : rien ne tourne hors des images que la vue demande, sauf le vent de « Belle », borné par ./balancement.ts.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { InstancedMesh } from 'three';
import { useBalancement } from './balancement-hook.ts';
import type { DetailPlant } from './geometries-plants.ts';
import { capacite, type BilanPlants, type RenduPlants } from './plants-rendu.ts';
import type { PlantsPlanche } from './plants.ts';
import type { PartPlanche } from './partages.ts';
import { seRecolte } from './recolte.ts';
import type { RenduCultures } from './rendu-cultures.ts';
import type { Scene, SceneFiltree } from './scene.ts';

export function Cultures({
  scene,
  filtree,
  plants,
  partages,
  supports,
  cultures,
  rendu,
  surBilan,
  balises,
  plancheActive,
  qualite,
}: {
  readonly scene: Scene;
  readonly filtree: SceneFiltree;
  /** Une entrée par volume de la scène, dans le même ordre. */
  readonly plants: readonly (PlantsPlanche | null)[];
  /** Les planches qui portent plusieurs cultures, ou une seule sur une partie. */
  readonly partages: ReadonlyMap<string, readonly PartPlanche[]>;
  /** T146 : les planches hors-sol qui montrent leur support, et sa hauteur. */
  readonly supports: ReadonlyMap<string, number>;
  readonly cultures: RenduCultures;
  /** Pour les balises seulement. */
  readonly rendu: RenduPlants;
  readonly surBilan: (b: BilanPlants) => void;
  readonly balises: boolean;
  readonly plancheActive: string | null;
  readonly qualite: DetailPlant;
}) {
  const invalider = useThree((s) => s.invalidate);
  const lireEtat = useThree((s) => s.get);
  const balancer = useBalancement();
  const pose = useRef<BilanPlants | null>(null);
  const dernier = useRef<ReturnType<RenduCultures['suivre']> | null>(null);
  const nbBalises = useMemo(() => plants.reduce((n, p) => n + (p !== null && seRecolte(p) ? 1 : 0), 0), [plants]);
  useEffect(
    () => () => {
      cultures.liberer();
      rendu.liberer();
    },
    [cultures, rendu],
  );

  useLayoutEffect(() => {
    cultures.fixerQualite(qualite);
    cultures.peupler(scene, filtree, plants, partages, supports);
    invalider();
  }, [cultures, qualite, scene, filtree, plants, partages, supports, invalider]);

  useLayoutEffect(() => {
    const { x, y, z } = lireEtat().camera.position;
    rendu.fixerCamera(x, y, z);
    rendu.fixerBalises(balises);
    rendu.fixerPlancheActive(plancheActive);
    pose.current = rendu.poser(scene, filtree, plants);
    dernier.current = null;
    cultures.rechoisir();
    invalider();
  }, [rendu, cultures, scene, filtree, plants, balises, nbBalises, plancheActive, lireEtat, invalider]);

  // Avant chaque image, après le vol de la caméra : les plants proches se choisissent, les balises gardent leur taille à l'écran.
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const b = cultures.suivre(camera, size.height, size.width, plancheActive);
    if (b !== dernier.current && pose.current !== null) {
      dernier.current = b;
      surBilan({ ...pose.current, plants: b.plants, formes: b.silhouettes, fruits: b.fruits, activeEnDetail: pose.current.activeEnDetail === null || plancheActive === null ? null : b.enDetail.has(plancheActive) });
    }
    rendu.fixerCamera(camera.position.x, camera.position.y, camera.position.z);
    rendu.ajusterBalises();
    balancer(qualite === 'belle' && b.plants > 0, (t) => {
      cultures.vent(t);
    });
  }, 0.5);

  return (
    <>
      <primitive object={cultures.groupe} />
      {nbBalises > 0 && (
        <instancedMesh
          key={capacite(nbBalises)}
          ref={(m: InstancedMesh | null) => {
            rendu.lierBalises(m);
          }}
          args={[rendu.geometrieBalise(), undefined, capacite(nbBalises)]}
          frustumCulled={false}
          count={0}
        >
          <meshLambertMaterial vertexColors />
        </instancedMesh>
      )}
    </>
  );
}
