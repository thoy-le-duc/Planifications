/**
 * T133 — les routes, chemins et passages dans la scène fiber : UN InstancedMesh pour toute la voirie (./voirie.ts), une couleur par
 * instance, au sol, avec son grain et les ombres. Chargé avec la ferme animée (./ferme-animee.ts), après la première image : le morceau de
 * la vue garde son poids.
 */
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { BoxGeometry, Color, type InstancedMesh, Object3D } from 'three';
import { matiereSol } from './matieres-3d.ts';
import type { Scene } from './scene.ts';
import { couchesVoirie } from './voirie.ts';

const temporaire = new Object3D();
const couleur = new Color();

export function Voirie3d({ scene: { chemins }, belle }: { readonly scene: Pick<Scene, 'chemins'>; /** Qualité « Belle » : les ombres se posent au sol. */ readonly belle: boolean }) {
  const invalider = useThree((s) => s.invalidate);
  // De la couche la plus basse à la plus haute : à profondeur égale (vu de très loin), la dernière dessinée l'emporte.
  const couches = useMemo(() => couchesVoirie(chemins ?? []), [chemins]);
  const n = couches.reduce((t, c) => t + c.boites.length, 0);
  const forme = useMemo(() => new BoxGeometry(), []);
  useEffect(() => () => {
    forme.dispose();
  }, [forme]);
  const m = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = m.current;
    if (mesh === null) return;
    let i = 0;
    for (const c of couches) {
      couleur.set(c.couleur);
      for (const b of c.boites) {
        temporaire.position.set(b.x, b.y, b.z);
        temporaire.rotation.set(0, b.angle, 0);
        temporaire.scale.set(b.ex, b.ey, b.ez);
        temporaire.updateMatrix();
        mesh.setMatrixAt(i, temporaire.matrix);
        mesh.setColorAt(i, couleur);
        i += 1;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalider();
  }, [couches, invalider]);
  if (n === 0) return null;
  return (
    <instancedMesh key={n} ref={m} args={[forme, undefined, n]} frustumCulled={false} receiveShadow={belle}>
      <meshLambertMaterial key={String(belle)} {...matiereSol(belle)} />
    </instancedMesh>
  );
}
