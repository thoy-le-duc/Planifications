/**
 * T164 — ce que l'écran « Planches » refait tire du plan pour le dessiner : les bandes des cultures présentes en même
 * temps, les mètres libres de chaque zone, les cultures en retard. Fonctions pures, sans React ni DOM.
 */
import type { BarrePlan, LigneEmplacementPlan, LignePlan } from './calculs.ts';

/** La bande d'une barre dans la hauteur de sa ligne : la `voie`-ième (comptée de 0) sur `sur`. */
export interface Voie {
  readonly voie: number;
  readonly sur: number;
}

const SEULE: Voie = { voie: 0, sur: 1 };

/**
 * Principe 5, « rien ne se cache » : les cultures qui se croisent dans le temps se partagent la hauteur de la ligne ;
 * les autres la gardent entière. `barres` dans l'ordre de leur début, comme le plan ; une qui finit le jour où l'autre
 * commence ne la croise pas. Rendu dans le même ordre.
 */
export function voies(barres: readonly Pick<BarrePlan, 'debutJour' | 'finJour'>[]): readonly Voie[] {
  const rendu: Voie[] = [];
  /** Groupe de barres qui se croisent de proche en proche : la fin de chaque bande, et les barres qu'il contient. */
  let bandes: number[] = [];
  let groupe: number[] = [];
  let finGroupe = -Infinity;
  const clore = () => {
    for (const i of groupe) rendu[i] = { voie: rendu[i]?.voie ?? 0, sur: bandes.length };
    bandes = [];
    groupe = [];
  };
  barres.forEach((b, i) => {
    if (b.debutJour >= finGroupe) clore();
    const libre = bandes.findIndex((fin) => fin <= b.debutJour);
    const voie = libre < 0 ? bandes.length : libre;
    bandes[voie] = b.finJour;
    finGroupe = Math.max(finGroupe, b.finJour);
    groupe.push(i);
    rendu[i] = { ...SEULE, voie };
  });
  clore();
  return rendu;
}

export interface LibreZone {
  readonly libreM: number;
  readonly totalM: number;
}

/**
 * Mètres libres de la semaine par zone racine : la somme de ce que la règle du cœur (T143) donne à chaque planche. Une
 * zone sans planche mesurée en mètres (gouttières, semaine hors saison) n'est pas rendue : jamais un faux zéro.
 */
export function metresLibres(lignes: readonly LignePlan[]): ReadonlyMap<string, LibreZone> {
  const zones = new Map<string, { libreM: number; totalM: number }>();
  for (const l of lignes) {
    if (l.sorte !== 'emplacement' || l.libreCm === undefined) continue;
    const z = zones.get(l.zoneId) ?? { libreM: 0, totalM: 0 };
    z.libreM += l.libreCm / 100;
    z.totalM += l.longueurM;
    zones.set(l.zoneId, z);
  }
  return zones;
}

export interface Retard {
  readonly ligne: LigneEmplacementPlan;
  readonly barre: BarrePlan;
}

/** Mise en place prévue avant aujourd'hui et pas faite. */
export const enRetard = (barre: BarrePlan, aujourdhui: string): boolean => barre.etat === 'prevu' && barre.du < aujourdhui;

/** Les cultures en retard, la plus ancienne d'abord ; à date égale, dans l'ordre du plan. */
export function retards(lignes: readonly LignePlan[], aujourdhui: string): readonly Retard[] {
  const trouves: Retard[] = [];
  for (const ligne of lignes) {
    if (ligne.sorte !== 'emplacement') continue;
    for (const barre of ligne.barres) if (enRetard(barre, aujourdhui)) trouves.push({ ligne, barre });
  }
  return trouves.sort((a, b) => (a.barre.du < b.barre.du ? -1 : a.barre.du > b.barre.du ? 1 : 0));
}

/** Hauteur d'une ligne de chapelle : un nom seul, serré. */
export const HAUTEUR_CHAPELLE_PX = 28;
/** La première zone n'a pas de carte avant elle : moins d'espace à laisser. */
export const HAUTEUR_PREMIERE_ZONE_PX = 40;
/** Bande d'une culture quand plusieurs se partagent la planche : 44 px au doigt (C6), et 1 px d'écart. */
export const HAUTEUR_BANDE_PX = 45;
/** Ce qui décide de la hauteur d'une ligne : sa sorte et, pour une planche, les dates de ses barres. */
export interface LigneMesuree {
  readonly sorte: LignePlan['sorte'];
  readonly barres?: readonly Pick<BarrePlan, 'debutJour' | 'finJour'>[];
}

/**
 * Hauteur d'une ligne : une planche grandit quand des cultures s'y partagent la hauteur, pour que chacune garde 44 px au
 * doigt. Les essais placent une ligne par `hautsDesLignes`, jamais par rang × hauteur.
 */
export function hauteurDeLigne(ligne: LigneMesuree, index: number, h: number): number {
  if (ligne.sorte === 'chapelle') return HAUTEUR_CHAPELLE_PX;
  if (ligne.sorte === 'zone') return index === 0 ? Math.min(h, HAUTEUR_PREMIERE_ZONE_PX) : h;
  if (ligne.barres === undefined || ligne.barres.length < 2) return h;
  let bandes = 1;
  for (const v of voies(ligne.barres)) if (v.sur > bandes) bandes = v.sur;
  return bandes === 1 ? h : Math.max(h, 4 + bandes * HAUTEUR_BANDE_PX);
}

/** Le haut de chaque ligne, et en dernier la hauteur de toutes. */
export function hautsDesLignes(lignes: readonly LigneMesuree[], h: number): readonly number[] {
  const hauts = [0];
  let y = 0;
  lignes.forEach((l, i) => {
    y += hauteurDeLigne(l, i, h);
    hauts.push(y);
  });
  return hauts;
}

/** La ligne qui contient `y` (bornée à la première et à la dernière). */
export function ligneA(hauts: readonly number[], y: number): number {
  let bas = 0;
  let haut = hauts.length - 2;
  while (bas < haut) {
    const milieu = (bas + haut + 1) >> 1;
    if ((hauts[milieu] ?? 0) <= y) bas = milieu;
    else haut = milieu - 1;
  }
  return Math.max(0, bas);
}
