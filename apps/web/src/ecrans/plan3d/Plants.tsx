/**
 * Vue 3D (T32b) — les plants stylisés, côté fiber : UN InstancedMesh par forme présente (7 au plus,
 * géométries partagées de ./geometries-plants.ts), plus UN seul pour les tuteurs, les poteaux (pergola du
 * kiwi, pieds de la gouttière hors-sol, T37b), les fruits et les balises « à récolter » (T32e : la même
 * double pyramide de 1 m, étirée et teintée par instance ; un seul appel de dessin pour les quatre, les
 * garde-fous de T29b sont tenus au téléphone ; les lignes de rang de T46 y passent aussi). Ce que dessine chaque plant (forme, hauteur du jour, positions) vient de
 * ./plants.ts, qui lit la croissance de T32a : aucun calcul de croissance ici. Le travail impératif (niveau
 * de détail, pose des instances) est dans ./plants-rendu.ts.
 *
 * Niveau de détail : avant chaque image, la caméra décide planche par planche si ses plants se voient ;
 * sinon leurs instances sont RETIRÉES (le compte de l'InstancedMesh baisse) et la planche entière
 * devient un volume à la hauteur du feuillage, à la couleur du filtre. Rendu à la demande : rien ne
 * tourne hors des images que la vue demande.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { MeshLambertMaterial, type InstancedMesh } from 'three';
import type { FormePlant } from '@planif/core/croissance';
import { seRecolte } from './recolte.ts';
import { capacite, type BilanPlants, type RenduPlants } from './plants-rendu.ts';
import { FORMES, FRUITS_MAX_TOTAL, instancesParForme, piedsDeGouttiere, PLANTS_MAX_TOTAL, type PlantsPlanche } from './plants.ts';
import type { Scene, SceneFiltree } from './scene.ts';
import type { DetailPlant } from './geometries-plants.ts';

import { balancementEncore, imageDeBalancement, PAS_BALANCEMENT_MS } from './balancement.ts';

/**
 * T102 : un matériau de feuillage qui se balance (vertex shader, sans coût sur le processeur) : le haut des plants bouge d'autant plus
 * qu'il est haut, chaque instance dans sa propre phase. `temps` est le seul uniforme.
 */
const TEMPS = { value: 0 };
function materiauFeuillage(balance: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ vertexColors: true });
  if (!balance) return m;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTemps = TEMPS;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTemps;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat phase = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.7;\n#else\nfloat phase = 0.0;\n#endif\ntransformed.x += sin(uTemps * 1.4 + phase) * 0.04 * position.y * position.y;\ntransformed.z += cos(uTemps * 1.1 + phase) * 0.03 * position.y * position.y;',
      );
  };
  m.customProgramCacheKey = () => 'feuillage-balance';
  return m;
}

export function Plants({
  scene,
  filtree,
  plants,
  rendu,
  surBilan,
  balises = true,
  appelsHorsPlants = 0,
  plancheActive = null,
  qualite = 'champ',
}: {
  readonly scene: Scene;
  readonly filtree: SceneFiltree;
  /** Une entrée par volume de la scène, dans le même ordre. */
  readonly plants: readonly (PlantsPlanche | null)[];
  readonly rendu: RenduPlants;
  readonly surBilan: (b: BilanPlants) => void;
  /** T117 : poser les balises « à récolter » (calque « Travaux »). Défaut : oui. */
  readonly balises?: boolean;
  /** Appels de dessin de la ferme sans ses plants (T37b) : au téléphone, les formes en détail tiennent dans le reste. */
  readonly appelsHorsPlants?: number;
  /** Planche visée par « Suivant » (id) : au téléphone, sa forme passe d'abord en détail. */
  readonly plancheActive?: string | null;
  /** T102 : « belle » : silhouettes plus détaillées et léger balancement ; « champ » : la silhouette simple, immobile. */
  readonly qualite?: DetailPlant;
}) {
  const enDetail = useRef(false);
  const derniereActivite = useRef<number | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const materiau = useMemo(() => materiauFeuillage(qualite === 'belle'), [qualite]);
  useEffect(
    () => () => {
      materiau.dispose();
    },
    [materiau],
  );
  useEffect(
    () => () => {
      if (minuteur.current !== null) clearTimeout(minuteur.current);
    },
    [],
  );
  const invalider = useThree((s) => s.invalidate);
  const lireEtat = useThree((s) => s.get);
  const besoin = useMemo(() => {
    const parForme = new Map<FormePlant, number>();
    for (const g of instancesParForme(plants)) parForme.set(g.forme, Math.min(PLANTS_MAX_TOTAL, g.nombreDePlants));
    return parForme;
  }, [plants]);
  // Poteaux : un par plant de kiwi, des pieds tous les 3 m environ par planche hors-sol.
  const nbPoteaux = useMemo(() => plants.reduce((n, p, i) => n + (p === null ? 0 : (p.structureM > 0 ? Math.min(p.nombre, PLANTS_MAX_TOTAL) : 0) + (p.surelevationM > 0 ? piedsDeGouttiere(scene.volumes[i]?.longueur ?? 0) : 0)), 0), [plants, scene]);
  const nbTuteurs = useMemo(() => plants.reduce((n, p) => n + (p !== null && p.forme === 'erige-tuteure' && p.echelleVerticale > 0 ? p.nombre : 0), 0), [plants]);
  // Tuteurs, poteaux (T37b), fruits et balises (T32e) : un seul maillage (une seule double pyramide), de la taille de ce qui peut s'y poser.
  const nbAccessoires = useMemo(() => {
    const fruits = Math.min(FRUITS_MAX_TOTAL, plants.reduce((n, p) => n + (p === null ? 0 : p.nombre * p.fruitsParPlant), 0));
    const lignes = plants.reduce((n, p) => n + (p === null ? 0 : p.lignesRangs.length), 0);
    return Math.min(nbTuteurs, PLANTS_MAX_TOTAL) + nbPoteaux + lignes + fruits + plants.reduce((n, p) => n + (p !== null && seRecolte(p) ? 1 : 0), 0);
  }, [plants, nbTuteurs, nbPoteaux]);
  useEffect(
    () => () => {
      rendu.liberer();
    },
    [rendu],
  );

  // La semaine, le plan, un filtre ou les plants ont changé : le détail est refait, tous les plants visibles sont reposés.
  useLayoutEffect(() => {
    rendu.fixerQualite(qualite);
    rendu.fixerAppelsHorsPlants(appelsHorsPlants);
    rendu.fixerPlancheActive(plancheActive);
    rendu.fixerBalises(balises);
    const { camera, size } = lireEtat();
    rendu.choisirDetail(scene, plants, camera.position.x, camera.position.y, camera.position.z, size.height, size.width);
    const bilan = rendu.poser(scene, filtree, plants);
    enDetail.current = bilan.plants > 0;
    surBilan(bilan);
    invalider();
  }, [rendu, qualite, scene, filtree, plants, besoin, nbAccessoires, appelsHorsPlants, plancheActive, balises, lireEtat, invalider, surBilan]);

  // Avant chaque image (après le vol de la caméra, avant le dessin) : le détail change-t-il ?
  useFrame(({ camera, size }) => {
    if (rendu.choisirDetail(scene, plants, camera.position.x, camera.position.y, camera.position.z, size.height, size.width)) {
      const bilan = rendu.poser(scene, filtree, plants);
      enDetail.current = bilan.plants > 0;
      surBilan(bilan);
    } else {
      // Les balises grandissent de loin pour rester lisibles : reposées seulement quand un cran est franchi.
      rendu.ajusterBalises();
    }
    // Balancement (Belle seulement) : seulement pendant un geste ou une animation de caméra et 2 s après (images qui ne sont pas les siennes),
    // jamais page cachée. Ses propres images ne comptent pas pour la qualité (balancement.ts).
    const maintenant = performance.now();
    if (!imageDeBalancement.attendue) derniereActivite.current = maintenant;
    if (qualite === 'belle' && enDetail.current && balancementEncore(derniereActivite.current, maintenant, document.hidden)) {
      TEMPS.value = maintenant / 1000;
      minuteur.current ??= setTimeout(() => {
        minuteur.current = null;
        if (!balancementEncore(derniereActivite.current, performance.now(), document.hidden)) return;
        imageDeBalancement.attendue = true;
        invalider();
      }, PAS_BALANCEMENT_MS);
    }
  }, 0.5);

  return (
    <>
      {FORMES.map((forme) => {
        const n = besoin.get(forme);
        if (n === undefined) return null;
        return (
          <instancedMesh
            key={`${forme}${String(capacite(n))}${qualite}`}
            ref={(m: InstancedMesh | null) => {
              rendu.lierMaillage(forme, m);
            }}
            args={[rendu.geometrie(forme, qualite), undefined, capacite(n)]}
            frustumCulled={false}
            count={0}
          >
            <primitive object={materiau} attach="material" />
          </instancedMesh>
        );
      })}
      {nbAccessoires > 0 && (
        <instancedMesh
          key={`accessoires${String(capacite(nbAccessoires))}`}
          ref={(m: InstancedMesh | null) => {
            rendu.lierTuteurs(m);
            rendu.lierPoteaux(m);
            rendu.lierFruits(m);
            rendu.lierBalises(m);
          }}
          args={[rendu.geometrieFruit(), undefined, capacite(nbAccessoires)]}
          frustumCulled={false}
          count={0}
        >
          <meshLambertMaterial vertexColors />
        </instancedMesh>
      )}
    </>
  );
}
