/**
 * T144 — la position d'une culture sur sa planche (`position_m`). Contrat : position.integration.test.ts.
 *
 * Deux téléphones hors ligne peuvent planter au même endroit : les deux saisies sont gardées, et le conflit se
 * voit (T03, décision 7 de T10e), comme pour une culture qui dépasse sa planche. Une position négative ou
 * démesurée est refusée par le cœur (`placeOccupee`). Reste ici ce qui n'a aucun sens : une position sur une
 * gouttière, qui se compte en pains. Seule une écriture qui PORTE une position est jugée, une fois tout le
 * lot écrit : un téléphone d'avant n'est jamais bloqué.
 */
import { sql } from 'drizzle-orm';
import type { Refus } from './motifs.ts';
import type { TransactionDb } from './references.ts';

interface Note {
  /** Rang de l'écriture qui porte le refus. */
  readonly index: number;
  readonly fermeId: string;
}
/** Occupations écrites avec une position. Clés : ids. */
export type SuiviPositions = Map<string, Note>;
export const aucunesPositions = (): SuiviPositions => new Map();

/** Après l'écriture d'une occupation : `recu`, les colonnes telles que reçues. */
export function noterPosition(suivi: SuiviPositions, id: string, recu: Readonly<Record<string, unknown>>, note: Note): void {
  if (recu.position_m != null) suivi.set(id, note);
}

/** Fin de lot : null si tout va bien, sinon l'écriture fautive et le refus. */
export async function verifierPositionsFinDeLot(tx: TransactionDb, suivi: SuiviPositions): Promise<{ readonly index: number; readonly refus: Refus } | null> {
  if (suivi.size === 0) return null;
  const r = await tx.execute<{ id: string; code: string }>(
    sql`SELECT o.id::text AS id, e.code FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
        WHERE o.id = ANY(${sql.param([...suivi.keys()])}::uuid[]) AND o.supprime_le IS NULL AND o.position_m IS NOT NULL AND e.sorte = 'gouttiere'
        ORDER BY e.code, o.id LIMIT 1`,
  );
  const [fautive] = r.rows;
  const note = suivi.get(fautive?.id ?? '');
  if (fautive === undefined || note === undefined) return null;
  return { index: note.index, refus: { motif: 'ecriture_invalide', precision: `la gouttière ${fautive.code.slice(0, 24)} se compte en pains : une culture n’y a pas de position`, fermeId: note.fermeId } };
}
