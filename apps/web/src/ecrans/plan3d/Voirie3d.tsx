/**
 * T133 — les routes, chemins et passages dans la scène fiber : un InstancedMesh par matière (./voirie.ts), au sol, avec son grain et les
 * ombres. Chargé avec la ferme animée (./ferme-animee.ts), après la première image : le morceau de la vue garde son poids.
 */
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { BoxGeometry, type InstancedMesh, Object3D } from 'three';
import { matiereSol } from './matieres-3d.ts';
import type { Scene } from './scene.ts';
import { couchesVoirie, type CoucheVoirie } from './voirie.ts';

const temporaire = new Object3D();
/** Vu de très loin, le tampon de profondeur ne distingue plus quelques centimètres : chaque couche avance d'un cran de plus. */
const RANG: Readonly<Record<CoucheVoirie['matiere'], number>> = { bas_cote: 1, trace: 2, gravier: 3, enrobe: 4, axe: 5 };

function Couche({ couche, forme, ombres }: { readonly couche: CoucheVoirie; readonly forme: BoxGeometry; readonly ombres: boolean }) {
  const invalider = useThree((s) => s.invalidate);
  const m = useRef<InstancedMesh>(null);
  const { boites, couleur } = couche;
  useLayoutEffect(() => {
    const mesh = m.current;
    if (mesh === null) return;
    boites.forEach((b, i) => {
      temporaire.position.set(b.x, b.y, b.z);
      temporaire.rotation.set(0, b.angle, 0);
      temporaire.scale.set(b.ex, b.ey, b.ez);
      temporaire.updateMatrix();
      mesh.setMatrixAt(i, temporaire.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalider();
  }, [boites, invalider]);
  return (
    <instancedMesh key={boites.length} ref={m} args={[forme, undefined, boites.length]} frustumCulled={false} receiveShadow={ombres}>
      <meshLambertMaterial key={String(ombres)} color={couleur} polygonOffset polygonOffsetFactor={-RANG[couche.matiere]} polygonOffsetUnits={-2 * RANG[couche.matiere]} {...matiereSol(ombres)} />
    </instancedMesh>
  );
}

export function Voirie3d({ scene: { chemins }, belle }: { readonly scene: Pick<Scene, 'chemins'>; /** Qualité « Belle » : les ombres se posent au sol. */ readonly belle: boolean }) {
  const couches = useMemo(() => couchesVoirie(chemins ?? []), [chemins]);
  const forme = useMemo(() => new BoxGeometry(), []);
  useEffect(() => () => {
    forme.dispose();
  }, [forme]);
  return couches.map((c) => <Couche key={c.matiere} couche={c} forme={forme} ombres={belle} />);
}
