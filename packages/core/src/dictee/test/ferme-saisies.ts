/** T143b — une ferme minimale pour le cœur (identifiants courts, inventés). */
import type { ContexteDictee, FermeDictee } from '../types.ts';

export const FERME_COEUR: FermeDictee = {
  zones: [{ id: 'z-e1', nom: 'E1' }, { id: 'z-serre', nom: 'Serre à légumes E' }],
  emplacements: [1, 2, 3, 4].map((n) => ({ id: `p${String(n)}`, zoneId: 'z-e1', code: `P${String(n)}` })),
  especes: [{ id: 'tomate', nom: 'Tomate' }, { id: 'fraise', nom: 'Fraise' }],
  varietes: [],
  itineraires: [],
};
export const CONTEXTE: ContexteDictee = { aujourdhui: '2026-09-30', ici: null };
