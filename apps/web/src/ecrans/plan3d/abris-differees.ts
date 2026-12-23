/**
 * T58 : relais de chargement des serres de la vue 3D, comme celui des vannes (T57). Le morceau 3D
 * n'importe que ce relais, à la demande ; Abris3d.tsx (cœur des abris, panneau partagé
 * d'Aujourd'hui, styles) vit dans son propre morceau et non dans celui de la 3D (budget
 * jsVue3dGzKio).
 */
import type { ReactNode } from 'react';
import type { ProprietesAbris3d } from './Abris3d.tsx';
import type { ProprietesChoixPlanche } from './ChoixPlanche.tsx';
import type { ProprietesTemps3d } from './Temps3d.tsx';
import type { ProprietesPanneauTravaux3d } from './PanneauTravaux.tsx';

export const chargerAbris3d = (): Promise<{ default: (p: ProprietesAbris3d) => ReactNode }> => import('./Abris3d.tsx');

/** T119 : de même pour le choix d'une planche (fiche, besoins, saisie) : un seul relais, moins de texte dans le morceau 3D. */
export const chargerChoixPlanche = (): Promise<{ default: (p: ProprietesChoixPlanche) => ReactNode }> => import('./ChoixPlanche.tsx').then((m) => ({ default: m.ChoixPlanche }));

/** T119 : le panneau « Travaux du jour » (calque décoché à l'ouverture) sort aussi du morceau 3D, qui garde sa marge. */
export const chargerTravaux3d = (): Promise<{ default: (p: ProprietesPanneauTravaux3d) => ReactNode }> => import('./PanneauTravaux.tsx').then((m) => ({ default: m.PanneauTravaux3d }));

/** T120 : le temps en mois et « À prévoir ». */
export const chargerTemps3d = (): Promise<{ default: (p: ProprietesTemps3d) => ReactNode }> => import('./Temps3d.tsx').then((m) => ({ default: m.Temps3d }));
