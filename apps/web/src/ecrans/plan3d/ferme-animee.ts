/**
 * T118 — la ferme animée, chargée à la demande : le moteur de trajets, les éclairages, les modèles et le dessin tiennent dans un seul
 * morceau, demandé après la première image de la vue 3D (le morceau de la vue garde son budget ; la ferme est déjà là quand les
 * véhicules arrivent). T111 : le décor (arbres, bassins, cours) et (T133) les routes et chemins y sont aussi, pour la même raison.
 */
export { Animation3d } from './Animation3d.tsx';
export { appelsCirculation, cleCirculation, genererCirculation, type Circulation } from './circulation.ts';
export { appelsDecor, Decor3d } from './Decor3d.tsx';
export { appelsEclairages, genererEclairages, type Eclairages } from './eclairages.ts';
export { Toiture3d } from './Toiture3d.tsx';
export { Voirie3d } from './Voirie3d.tsx';
export { Vivante } from './Vivante.tsx';
