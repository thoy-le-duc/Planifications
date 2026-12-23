/**
 * T58 : relais de chargement des serres de la vue 3D, comme celui des vannes (T57). Le morceau 3D
 * n'importe que ce relais, à la demande ; Abris3d.tsx (cœur des abris, panneau partagé
 * d'Aujourd'hui, styles) vit dans son propre morceau et non dans celui de la 3D (budget
 * jsVue3dGzKio).
 */
import type { ReactNode } from 'react';
import type { ProprietesAbris3d } from './Abris3d.tsx';
import type { ProprietesAPlacer } from './APlacer.tsx';
import type { ProprietesCalques3d } from './Calques3d.tsx';
import type { ProprietesChoixPlanche } from './ChoixPlanche.tsx';
import type { ProprietesTemps3d } from './Temps3d.tsx';
import type { ProprietesPanneauTravaux3d } from './PanneauTravaux.tsx';
import type { ProprietesRangement3d } from './Rangement3d.tsx';

export const chargerAbris3d = (): Promise<{ default: (p: ProprietesAbris3d) => ReactNode }> => import('./Abris3d.tsx');

/** T119 : de même pour le choix d'une planche (fiche, besoins, saisie) : un seul relais, moins de texte dans le morceau 3D. */
export const chargerChoixPlanche = (): Promise<{ default: (p: ProprietesChoixPlanche) => ReactNode }> => import('./ChoixPlanche.tsx').then((m) => ({ default: m.ChoixPlanche }));

/** T122c : la liste « À placer » du tiroir, à la demande elle aussi (seulement quand il reste une zone à placer). */
export const chargerAPlacer = (): Promise<{ default: (p: ProprietesAPlacer) => ReactNode }> => import('./APlacer.tsx').then((m) => ({ default: m.APlacer }));

/** T119 : le panneau « Travaux du jour » (calque décoché à l'ouverture) sort aussi du morceau 3D, qui garde sa marge. */
export const chargerTravaux3d = (): Promise<{ default: (p: ProprietesPanneauTravaux3d) => ReactNode }> => import('./PanneauTravaux.tsx').then((m) => ({ default: m.PanneauTravaux3d }));

/** T122c : le bouton « Afficher » (T117) et le lieu de rangement (T61) passent aussi par ce relais. */
export const chargerCalques3d = (): Promise<{ default: (p: ProprietesCalques3d) => ReactNode }> => import('./Calques3d.tsx').then((m) => ({ default: m.Calques3d }));
export const chargerRangement3d = (): Promise<{ default: (p: ProprietesRangement3d) => ReactNode }> => import('./Rangement3d.tsx');
export { chargerVannes3d } from './vannes-differees.ts';
/** T120 : le temps en mois et « À prévoir ». */
export const chargerTemps3d = (): Promise<{ default: (p: ProprietesTemps3d) => ReactNode }> => import('./Temps3d.tsx').then((m) => ({ default: m.Temps3d }));
