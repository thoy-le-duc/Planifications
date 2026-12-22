/**
 * T119 — tout ce que « toucher une planche » demande, en un morceau chargé après la première image
 * de la 3D (./planche-differee.ts) : le pointage, la surbrillance, la fiche, et le glissement de
 * caméra qui dégage la planche de dessous la fiche. Le morceau 3D n'en garde que le branchement.
 */
import { Vector3, type Camera } from 'three';
import type { Point3 } from './cadrage.ts';

export { plancheAuDoigt } from './choix-planche.ts';
export { FichePlanche } from './FichePlanche.tsx';
export { Surbrillance } from './Surbrillance.tsx';

/** La fiche occupe au plus le bas de la scène : une planche dessinée sous cette part de la hauteur remonte… */
const PART_LIMITE = 0.4;
/** … jusqu'à cette part. */
const PART_VISEE = 0.32;

/** Pixel d'un point de la scène dans une toile de `largeur` × `hauteur`, `null` derrière la caméra. */
export function projecteur(camera: Camera, largeur: number, hauteur: number) {
  const v = new Vector3();
  return (x: number, y: number, z: number) => {
    v.set(x, y, z).project(camera);
    return v.z < 1 ? { x: ((v.x + 1) / 2) * largeur, y: ((1 - v.y) / 2) * hauteur } : null;
  };
}

/**
 * De combien glisser la caméra (à plat, sans la tourner) pour que le point ne soit pas sous la
 * fiche ; `null` s'il est déjà au-dessus.
 */
export function degagement(camera: Camera, point: Point3): { readonly x: number; readonly z: number } | null {
  camera.updateMatrixWorld();
  const p = new Vector3(point.x, point.y, point.z).project(camera);
  if (p.y > 1 - 2 * PART_LIMITE) return null;
  // Le point du même plan horizontal que l'on voit aujourd'hui là où la planche doit venir.
  const rayon = new Vector3(p.x, 1 - 2 * PART_VISEE, 0.5).unproject(camera).sub(camera.position);
  const t = (point.y - camera.position.y) / rayon.y;
  return t > 0 ? { x: point.x - (camera.position.x + rayon.x * t), z: point.z - (camera.position.z + rayon.z * t) } : null;
}
