/**
 * T144 — la position d'une culture sur sa planche (`position_m`). Contrat : position.integration.test.ts.
 *
 * Seules les écritures qui PORTENT une position sont jugées : un téléphone d'avant n'en écrit pas, il n'est
 * jamais bloqué. Chaque écriture se note ici ; l'état final est relu une fois tout le lot écrit, sous le
 * verrou de la ferme : l'ordre du lot ne compte pas, et deux téléphones passent l'un après l'autre.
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

const PRECISIONS = {
  gouttiere: (code: string) => `la gouttière ${code} se compte en pains : une culture n’y a pas de position`,
  deborde: (code: string) => `la culture dépasse la longueur de la planche ${code}`,
  prise: (code: string) => `une autre culture occupe déjà cette place sur la planche ${code} à ces dates`,
} as const;

/** Fin de lot : null si tout va bien, sinon l'écriture fautive et le refus. Au centimètre ; une fin de culture n'est pas comprise. */
export async function verifierPositionsFinDeLot(tx: TransactionDb, suivi: SuiviPositions): Promise<{ readonly index: number; readonly refus: Refus } | null> {
  if (suivi.size === 0) return null;
  const r = await tx.execute<{ id: string; code: string; probleme: keyof typeof PRECISIONS }>(
    sql`WITH ecrites AS (
          SELECT o.id, o.ferme_id, o.emplacement_id, e.code, e.sorte, e.longueur_m AS planche,
                 round(o.position_m, 2) AS de, round(o.position_m, 2) + round(o.longueur_m, 2) AS a,
                 COALESCE(o.reel_du, o.prevu_du) AS du, COALESCE(o.reel_au, o.prevu_au) AS au
          FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
          WHERE o.id = ANY(${sql.param([...suivi.keys()])}::uuid[]) AND o.supprime_le IS NULL AND o.position_m IS NOT NULL
        ), jugees AS (
          SELECT x.id, x.code, CASE
            WHEN x.sorte = 'gouttiere' THEN 'gouttiere'
            WHEN x.a > round(x.planche, 2) THEN 'deborde'
            WHEN EXISTS (
              SELECT 1 FROM occupation b
              WHERE b.emplacement_id = x.emplacement_id AND b.ferme_id = x.ferme_id AND b.id <> x.id
                AND b.supprime_le IS NULL AND b.position_m IS NOT NULL AND b.longueur_m IS NOT NULL
                AND round(b.position_m, 2) < x.a AND x.de < round(b.position_m, 2) + round(b.longueur_m, 2)
                AND COALESCE(b.reel_du, b.prevu_du) < x.au AND x.du < COALESCE(b.reel_au, b.prevu_au)
            ) THEN 'prise'
          END AS probleme
          FROM ecrites x
        )
        SELECT id::text AS id, code, probleme FROM jugees WHERE probleme IS NOT NULL ORDER BY code, id LIMIT 1`,
  );
  const [fautive] = r.rows;
  const note = suivi.get(fautive?.id ?? '');
  if (fautive === undefined || note === undefined) return null;
  return { index: note.index, refus: { motif: 'ecriture_invalide', precision: PRECISIONS[fautive.probleme](fautive.code.slice(0, 24)), fermeId: note.fermeId } };
}
