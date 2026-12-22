/**
 * T119 : relais de chargement du choix d'une planche (comme ./vannes-differees.ts) : la liste des
 * fichiers que la fiche précharge (saisie, besoins, cœur, styles) vit dans ce petit morceau-ci et
 * non dans celui de la 3D (budget jsVue3dGzKio).
 */
export const chargerChoixPlanche = () => import('./ChoixPlanche.tsx');
