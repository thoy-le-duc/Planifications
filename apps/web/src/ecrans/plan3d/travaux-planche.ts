/**
 * T148 — pour chaque planche, la sorte de travail à faire et s'il est fait. Pur : les tâches sont
 * celles de l'écran « Aujourd'hui », dans son ordre (en retard d'abord, puis la semaine). La fiche
 * d'une planche (./TravailPlanche.tsx) en tire sa liste ; T194 y posera paniers et outils.
 */
import type { CategorieIntervention, TacheSemainier } from '@planif/core';
import { tachesDeLEcran, type TacheJour } from '../aujourdhui/index.ts';

export type SorteDeTravail = Exclude<TacheSemainier['etape'], 'travail'> | CategorieIntervention;

export interface TravailDePlanche {
  /** TacheJour.cle. */
  readonly cle: string;
  readonly sorte: SorteDeTravail;
  readonly fait: boolean;
}

/** Les tâches du jour dans l'ordre de l'écran « Aujourd'hui ». */
export function dansLOrdreDuJour(taches: readonly TacheJour[]): TacheJour[] {
  const toutes = tachesDeLEcran(taches);
  return [...toutes.filter((t) => t.tache.enRetard), ...toutes.filter((t) => !t.tache.enRetard)];
}

const surLaPlanche = (t: TacheJour, plancheId: string): boolean => t.tache.emplacements.some((e) => e.id === plancheId);

export function tachesDeLaPlanche(taches: readonly TacheJour[], plancheId: string): TacheJour[] {
  return dansLOrdreDuJour(taches).filter((t) => surLaPlanche(t, plancheId));
}

/** Par planche, ses travaux du jour ; une planche sans travail est absente. */
export function travauxParPlanche(taches: readonly TacheJour[], estFaite: (cle: string) => boolean): ReadonlyMap<string, readonly TravailDePlanche[]> {
  const parPlanche = new Map<string, TravailDePlanche[]>();
  for (const t of dansLOrdreDuJour(taches)) {
    const travail: TravailDePlanche = { cle: t.cle, sorte: t.tache.etape === 'travail' ? t.tache.travail.categorie : t.tache.etape, fait: estFaite(t.cle) };
    for (const { id } of t.tache.emplacements) {
      const liste = parPlanche.get(id);
      if (liste === undefined) parPlanche.set(id, [travail]);
      else liste.push(travail);
    }
  }
  return parPlanche;
}
