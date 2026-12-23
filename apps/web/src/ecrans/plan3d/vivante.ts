/**
 * T103 — la ferme vit : ce que la 3D dessine en plus des états saisis des serres (T58) : une lueur chaude quand le chauffage est
 * en marche (plus visible la nuit), un voile sous la bâche quand il est tiré. Pur : ni React, ni three. Les états viennent des
 * `ouvertures` posées par ./abris.ts ; sans état saisi (abri sans équipement, état inconnu), rien n'est dessiné.
 */
import type { BatimentScene } from './scene.ts';
import { partiesDe } from './structure-serre.ts';

type Serre = Pick<BatimentScene, 'id' | 'x' | 'z' | 'angle' | 'largeur' | 'profondeur' | 'hauteur' | 'ouvertures' | 'parties'>;

/** Une lueur : une dalle chaude posée dans la serre, à sa taille (le dessin la rentre un peu) (le centre et l'angle de la serre). */
export interface LueurChauffage {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly angle: number;
  readonly largeur: number;
  readonly profondeur: number;
  /** Hauteur (m) du plan de la lueur : au ras des plants. */
  readonly y: number;
}

/** Un voile tiré : une nappe sous la bâche, à mi-hauteur de la serre. */
export interface VoileTire {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly largeur: number;
  readonly profondeur: number;
}

const avec = <T>(batiments: readonly Serre[], etat: 'chauffage' | 'voile', f: (b: Serre) => T): T[] => batiments.filter((b) => b.ouvertures?.[etat] === true).flatMap((b) => partiesDe(b)).map(f);

/** Une lueur par serre (T127 : par partie d'une grande serre découpée) dont le chauffage est en marche. */
export const lueursChauffage = (batiments: readonly Serre[]): LueurChauffage[] =>
  avec(batiments, 'chauffage', (b) => ({ id: b.id, x: b.x, z: b.z, angle: b.angle, largeur: b.largeur, profondeur: b.profondeur, y: 0.4 }));

/** Un voile par serre dont le voile est tiré : sous le faîtage, jamais au sol. */
export const voilesTires = (batiments: readonly Serre[]): VoileTire[] =>
  avec(batiments, 'voile', (b) => ({ id: b.id, x: b.x, y: b.hauteur * 0.6, z: b.z, angle: b.angle, largeur: b.largeur, profondeur: b.profondeur }));

/** Opacité de la lueur : franche la nuit, discrète le jour (le soleil la couvre). */
export const opaciteLueur = (nuit: boolean): number => (nuit ? 0.7 : 0.28);
