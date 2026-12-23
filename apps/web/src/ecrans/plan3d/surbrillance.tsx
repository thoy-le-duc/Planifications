/**
 * Le dessin d'une planche choisie (T119) ou à prévoir (T120) : voile et liseré jaunes, par-dessus
 * tout. Rien ne s'anime. Aucun import de three à l'exécution (la forme est donnée par la vue).
 */
import type { ReactNode } from 'react';
import type { BufferGeometry } from 'three';
import { COULEUR_CHOIX_3D } from '../../ui/jetons.ts';
import type { VolumeTouchable } from './choix-planche.ts';

/** Largeur du liseré (m), et débord autour de la planche. */
const LISERE_M = 0.18;

/** Voile et liseré autour de la planche, par-dessus tout. */
export function surbrillance(butte: BufferGeometry, { x, z, longueur, largeur, angle, hauteur }: VolumeTouchable, voile = true): ReactNode {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const pieces: readonly (readonly [number, number, number, number, number])[] = [
    [0, 0, longueur, largeur, voile ? 0.35 : 0],
    [0, -(largeur + LISERE_M) / 2, longueur + 2 * LISERE_M, LISERE_M, 1],
    [0, (largeur + LISERE_M) / 2, longueur + 2 * LISERE_M, LISERE_M, 1],
    [-(longueur + LISERE_M) / 2, 0, LISERE_M, largeur, 1],
    [(longueur + LISERE_M) / 2, 0, LISERE_M, largeur, 1],
  ];
  return pieces.map(([dx, dz, ex, ez, opacite], i) => (
    <mesh key={i} geometry={butte} position={[x + dx * cos + dz * sin, hauteur + 0.06, z - dx * sin + dz * cos]} rotation={[0, angle, 0]} scale={[ex, 0.04, ez]} renderOrder={10}>
      <meshBasicMaterial color={COULEUR_CHOIX_3D} transparent opacity={opacite} depthTest={false} depthWrite={false} />
    </mesh>
  ));
}
