/**
 * T133 — les routes, chemins et passages dans la scène fiber : UN maillage pour toute la voirie (./voirie.ts), une couleur par sommet, au
 * sol, avec son grain et les ombres. Chargé avec la ferme animée (./ferme-animee.ts), après la première image : le morceau de la vue garde
 * son poids. T135 : même matière que le terrain (couleurs par sommet, sans instances), donc même programme, déjà prêt sur la carte
 * graphique : la première image des routes ne coûte pas plus qu'une autre.
 */
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Object3D } from 'three';
import { matiereSol } from './matieres-3d.ts';
import type { Scene } from './scene.ts';
import { bordsDeChemin, couchesVoirie, type CoucheVoirie } from './voirie.ts';

/** Les boîtes en une géométrie, de la couche la plus basse à la plus haute : la dernière dessinée l'emporte. */
export function geometrieVoirie(couches: readonly CoucheVoirie[]): BufferGeometry {
  const boite = new BoxGeometry().toNonIndexed();
  const pose = new Object3D();
  const couleur = new Color();
  const [positions, normales, couleurs]: [number[], number[], number[]] = [[], [], []];
  for (const c of couches) {
    couleur.set(c.couleur);
    for (const b of c.boites) {
      pose.position.set(b.x, b.y, b.z);
      pose.rotation.set(0, b.angle, 0);
      pose.scale.set(b.ex, b.ey, b.ez);
      pose.updateMatrix();
      const f = boite.clone().applyMatrix4(pose.matrix);
      positions.push(...f.getAttribute('position').array);
      // T130 : les tranches sont éclairées comme le dessus : à l'ombre, elles faisaient un trait noir au bord de la route.
      for (let i = f.getAttribute('position').count; i > 0; i -= 1) normales.push(0, 1, 0);
      for (let i = f.getAttribute('position').count; i > 0; i -= 1) couleurs.push(couleur.r, couleur.g, couleur.b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normales, 3));
  g.setAttribute('color', new Float32BufferAttribute(couleurs, 3));
  return g;
}

/**
 * T131 : en vue rasante, la profondeur ne départage plus des couches distantes de quelques millimètres. La voirie, posée au sol (rien
 * au-dessus de lui ne passe derrière elle), se dessine après le sol, dans l'ordre de ses couches, sans écrire la profondeur, et tirée
 * vers la caméra ; les bâches (ordre 1) viennent ensuite. Le décalage reste d'un quart de pixel : à deux, en vue rasante, la route
 * mangeait le bas des roues.
 */
const APRES_LE_SOL = 0.5;

/**
 * T131 : sans profondeur écrite, une boîte ne se cache plus elle-même ; son dessous et ses tranches de dos, éclairés à l'envers (matière à
 * deux faces), repeindraient la voirie en noir. On ne dessine que les dessus : la troisième face d'une BoxGeometry (sommets 12 à 17 de 36).
 */
function dessusSeuls(g: BufferGeometry): BufferGeometry {
  const boites = g.getAttribute('position').count / 36;
  g.setIndex(Array.from({ length: boites * 6 }, (_, i) => Math.floor(i / 6) * 36 + 12 + (i % 6)));
  return g;
}

export function Voirie3d({ scene: { chemins }, belle }: { readonly scene: Pick<Scene, 'chemins'>; /** Qualité « Belle » : les ombres se posent au sol. */ readonly belle: boolean }) {
  const invalider = useThree((s) => s.invalidate);
  const couches = useMemo(() => couchesVoirie(chemins ?? []), [chemins]);
  const geometrie = useMemo(() => dessusSeuls(geometrieVoirie([...bordsDeChemin(couches), ...couches])), [couches]);
  useLayoutEffect(() => {
    invalider();
  }, [geometrie, invalider]);
  useEffect(() => () => {
    geometrie.dispose();
  }, [geometrie]);
  if (couches.length === 0) return null;
  return (
    <mesh geometry={geometrie} frustumCulled={false} receiveShadow={belle} renderOrder={APRES_LE_SOL}>
      <meshLambertMaterial key={String(belle)} vertexColors side={DoubleSide} depthWrite={false} polygonOffset polygonOffsetFactor={-0.25} polygonOffsetUnits={-4} {...matiereSol(belle)} />
    </mesh>
  );
}
