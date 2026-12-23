/**
 * T122b — la vue d'ouverture : celle de ./cadrage.ts (toute la ferme, au plus près), regardée du sud au téléphone, façades au soleil.
 * La meilleure vue et son opposée remplissent presque autant l'écran : si la meilleure regarde depuis le nord et que l'opposée ne recule
 * pas de plus d'un dixième, on prend l'opposée. Sur ordinateur (sans réserve), la vue de T28c, inchangée.
 */
import { cadragePointsReserve, meilleureVueDeFerme, type Point3, type Pose, type Reserve } from './cadrage.ts';

const RECUL_EN_PLUS = 1.1;

const recul = ({ position: p, cible: c }: Pose): number => Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z);

export function vueOuverture(points: readonly Point3[], champ: number, rapport: number, azimutPrefere: number, reserve?: Reserve): ReturnType<typeof meilleureVueDeFerme> {
  const v = meilleureVueDeFerme(points, champ, rapport, azimutPrefere, reserve);
  if (v === null || reserve === undefined || Math.cos(v.azimut) > -1e-9) return v;
  const azimut = v.azimut + Math.PI;
  const pose = cadragePointsReserve(points, champ, rapport, { x: Math.sin(azimut), z: Math.cos(azimut) }, reserve);
  return pose !== null && recul(pose) <= recul(v.pose) * RECUL_EN_PLUS ? { azimut, pose } : v;
}
