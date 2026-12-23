/**
 * T118 — la ferme animée, chargée à la demande : le moteur de trajets, les éclairages, les modèles et le dessin tiennent dans un seul
 * morceau, demandé après la première image de la vue 3D (le morceau de la vue garde son budget ; la ferme est déjà là quand les
 * véhicules arrivent). T111 : le décor (arbres, bassins, cours) et (T133) les routes et chemins y sont aussi, pour la même raison.
 * T135 : rien n'y bloque l'écran : trajets par tranches (./preparation-ferme.ts), pièces posées une à une (./FermeAnimee.tsx).
 */
export { appelsCirculation, cleCirculation } from './circulation.ts';
export { appelsDecor } from './Decor3d.tsx';
export { appelsEclairages } from './eclairages.ts';
export { FermeAnimee } from './FermeAnimee.tsx';
export { preparerFerme } from './preparation-ferme.ts';
