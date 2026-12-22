/**
 * T118 — la ferme animée, chargée à la demande : le moteur de trajets, les éclairages, les modèles et le dessin tiennent dans un seul
 * morceau, demandé après la première image de la vue 3D (le morceau de la vue garde son budget ; la ferme est déjà là quand les
 * véhicules arrivent).
 */
export { Animation3d } from './Animation3d.tsx';
export { appelsCirculation, cleCirculation, genererCirculation, type Circulation } from './circulation.ts';
export { appelsEclairages, genererEclairages, type Eclairages } from './eclairages.ts';
