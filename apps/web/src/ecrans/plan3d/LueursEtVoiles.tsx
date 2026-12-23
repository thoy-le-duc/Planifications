/**
 * T103 — chauffage et voile des serres. T122c : dessiné avec la ferme animée (./ferme-animee.ts), à la demande, pour que le
 * morceau de la vue garde sa marge. La vue donne ce qu'il y a à dessiner et la boîte unité : importer ses modules à l'exécution
 * la couperait en deux morceaux.
 */
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Color, Object3D, type BufferGeometry, type InstancedMesh } from 'three';
import { COULEUR_LUEUR_CHAUFFAGE_3D } from '../../ui/jetons.ts';
import type { LueurChauffage, VoileTire } from './vivante.ts';

/** Part de la largeur d'une serre que prend le voile : plus étroit que la bâche, car il est tiré sous l'arrondi. */
const PART_VOILE = 0.75;
const COULEUR_VOILE = 0xf4f1e6;
const temporaire = new Object3D();

/**
 * T103 : l'état saisi des serres se voit. Chauffage en marche : une lueur chaude sur toute la serre, franche la nuit, discrète le
 * jour ; voile tiré : une nappe claire sous la bâche. Les deux sont UN SEUL InstancedMesh (une couleur par instance), absent
 * (aucun appel de dessin) sans état saisi ; aucune animation : l'image ne change qu'avec l'état, l'heure ou la caméra.
 */
export function LueursEtVoiles({ lueurs, voiles, nuit, opacite, boite }: { readonly lueurs: readonly LueurChauffage[]; readonly voiles: readonly VoileTire[]; readonly nuit: boolean; readonly opacite: number; readonly boite: () => BufferGeometry }) {
  const invalider = useThree((s) => s.invalidate);
  const forme = useMemo(() => boite(), [boite]);
  useEffect(() => () => {
    forme.dispose();
  }, [forme]);
  const m = useRef<InstancedMesh>(null);
  const n = lueurs.length + voiles.length;
  useLayoutEffect(() => {
    const mesh = m.current;
    if (mesh === null) return;
    const lueur = new Color(COULEUR_LUEUR_CHAUFFAGE_3D);
    // La nuit, le voile (sans lumière propre) s'assombrit : il ne brille pas comme le chauffage.
    const voile = new Color(COULEUR_VOILE).multiplyScalar(nuit ? 0.45 : 1);
    const poser = (i: number, c: Color, x: number, y: number, z: number, angle: number, ex: number, ey: number, ez: number): void => {
      temporaire.position.set(x, y, z);
      temporaire.rotation.set(0, angle, 0);
      temporaire.scale.set(ex, ey, ez);
      temporaire.updateMatrix();
      mesh.setMatrixAt(i, temporaire.matrix);
      mesh.setColorAt(i, c);
    };
    lueurs.forEach((l, i) => {
      poser(i, lueur, l.x, l.y, l.z, l.angle, l.largeur * 0.9, 0.04, l.profondeur * 0.95);
    });
    voiles.forEach((v, i) => {
      poser(lueurs.length + i, voile, v.x, v.y, v.z, v.angle, v.largeur * PART_VOILE, 0.03, v.profondeur * 0.97);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalider();
  }, [lueurs, voiles, nuit, invalider]);
  if (n === 0) return null;
  return (
    <instancedMesh key={`v${String(n)}`} ref={m} args={[forme, undefined, n]} frustumCulled={false}>
      <meshBasicMaterial transparent opacity={opacite} depthWrite={false} />
    </instancedMesh>
  );
}
