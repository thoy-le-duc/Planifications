/**
 * T119 — la planche choisie s'allume : un voile clair et un liseré jaune, dessinés par-dessus tout
 * (bâche de serre, arbre), sans écriture de profondeur. Deux appels de dessin, et seulement tant
 * qu'une planche est choisie ; rien ne s'anime (aucune image quand rien ne change).
 */
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { BoxGeometry, InstancedMesh, Object3D } from 'three';
import type { VolumeTouchable } from './choix-planche.ts';

const JAUNE = '#ffd21f';
/** Largeur du liseré (m), et débord autour de la planche. */
const LISERE_M = 0.18;
const pose = new Object3D();

export function Surbrillance({ volume }: { readonly volume: VolumeTouchable }) {
  const invalider = useThree((s) => s.invalidate);
  const bords = useRef<InstancedMesh>(null);
  const boite = useMemo(() => new BoxGeometry(1, 1, 1), []);
  useEffect(
    () => () => {
      boite.dispose();
      invalider();
    },
    [boite, invalider],
  );
  const { x, z, longueur, largeur, angle, hauteur } = volume;
  const y = hauteur + 0.06;
  useLayoutEffect(() => {
    const m = bords.current;
    if (m === null) return;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const l = longueur + 2 * LISERE_M;
    const cotes: readonly (readonly [number, number, number, number])[] = [
      [0, -(largeur + LISERE_M) / 2, l, LISERE_M],
      [0, (largeur + LISERE_M) / 2, l, LISERE_M],
      [-(longueur + LISERE_M) / 2, 0, LISERE_M, largeur],
      [(longueur + LISERE_M) / 2, 0, LISERE_M, largeur],
    ];
    cotes.forEach(([dx, dz, ex, ez], i) => {
      pose.position.set(x + dx * cos + dz * sin, y, z - dx * sin + dz * cos);
      pose.rotation.set(0, angle, 0);
      pose.scale.set(ex, 0.08, ez);
      pose.updateMatrix();
      m.setMatrixAt(i, pose.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    invalider();
  }, [x, y, z, longueur, largeur, angle, invalider]);
  return (
    <>
      <mesh geometry={boite} position={[x, y, z]} rotation={[0, angle, 0]} scale={[longueur, 0.02, largeur]} renderOrder={10}>
        <meshBasicMaterial color={JAUNE} transparent opacity={0.35} depthTest={false} depthWrite={false} />
      </mesh>
      <instancedMesh ref={bords} args={[boite, undefined, 4]} frustumCulled={false} renderOrder={11}>
        <meshBasicMaterial color={JAUNE} transparent depthTest={false} depthWrite={false} />
      </instancedMesh>
    </>
  );
}
