/**
 * T185 — un traitement noté après coup : les récoltes déjà notées pendant son délai avant récolte, dites avant
 * d'enregistrer, sans bloquer. La règle est celle qui interdit une récolte (`interdictionRecolte`, du cœur), lue
 * dans l'autre sens. Lecture bornée aux récoltes de ces jours-là (index ferme_type) et à leurs corrections.
 */
import { interdictionRecolte, type TraitementLu } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { enVigueur, listeTextes } from '../calculs.ts';

export interface RecolteNotee {
  readonly id: string;
  readonly date: string;
  readonly horodatage: string;
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
  readonly emplacementIds: readonly string[];
  readonly cultureId: string | null;
}

const COLONNES = `e.id, e.date, e.horodatage, e.remplace_sorte, e.remplace_evenement_id, e.emplacement_ids, e.serie_id, e.campagne_id`;

/**
 * Comme pour les délais d'Aujourd'hui (../dar.ts) : les récoltes de la période, puis les corrections et annulations
 * d'une autre date (une récolte a pu en sortir). Paramètres : ferme, du, avant, ferme, du, avant.
 */
const SQL = `SELECT ${COLONNES} FROM evenement e WHERE e.ferme_id = ? AND e.type = 'recolte' AND e.date >= ? AND e.date < ?
  UNION ALL SELECT ${COLONNES} FROM evenement e WHERE e.remplace_evenement_id >= '' AND +e.ferme_id = ? AND +e.type = 'recolte' AND NOT (+e.date >= ? AND +e.date < ?)`;

interface Ligne {
  readonly id: string;
  readonly date: string;
  readonly horodatage: string;
  readonly remplace_sorte: string | null;
  readonly remplace_evenement_id: string | null;
  readonly emplacement_ids: string | null;
  readonly serie_id: string | null;
  readonly campagne_id: string | null;
}

/** Récoltes en vigueur de la ferme, du jour `du` (compris) au jour `avant` (exclu). */
export async function lireRecoltesNotees(porte: PorteDonnees, fermeId: string, du: string, avant: string): Promise<RecolteNotee[]> {
  const lignes = await porte.lire<Ligne>(SQL, [fermeId, du, avant, fermeId, du, avant]);
  const lues = lignes.map((l): RecolteNotee => ({
    id: l.id,
    date: l.date,
    horodatage: l.horodatage,
    remplaceSorte: l.remplace_sorte === 'correction' || l.remplace_sorte === 'annulation' ? l.remplace_sorte : null,
    remplaceEvenementId: l.remplace_evenement_id,
    emplacementIds: listeTextes(l.emplacement_ids),
    cultureId: l.serie_id ?? l.campagne_id,
  }));
  return enVigueur(lues).filter((r) => r.date >= du && r.date < avant);
}

export interface TraitementAVenir {
  readonly date: string;
  readonly recolteAutoriseeLe: string;
  readonly emplacementIds: readonly string[];
  readonly cultureId: string | null;
}

/** Les jours, dans l'ordre, où une récolte a été notée malgré ce traitement. */
export function joursRecoltes(recoltes: readonly RecolteNotee[], t: TraitementAVenir): string[] {
  const traitement: TraitementLu = { id: 'a-venir', horodatage: '', remplaceSorte: null, remplaceEvenementId: null, produitPhytoId: '', ...t };
  return [...new Set(recoltes.filter((r) => interdictionRecolte([traitement], r.emplacementIds, r.date, r.cultureId) !== null).map((r) => r.date))].sort();
}
