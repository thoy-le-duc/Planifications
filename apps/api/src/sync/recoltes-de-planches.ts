/**
 * T178 — les récoltes sans série ni campagne d'une plantation, lues dans Postgres. Elles ne disent que leurs
 * planches ; ce qui compte pour la plantation est décidé par le cœur (`recoltesDePlantation`), la même fonction
 * qu'au téléphone (apps/web, plantation/ecritures.ts) : les deux acceptent et refusent les mêmes cas.
 *
 * Toute lecture est filtrée par la ferme de la plantation, déjà vérifiée par l'appelant : une planche ou une
 * récolte d'une autre ferme n'est jamais lue.
 */
import { recoltesDePlantation, type RecolteDePlantation } from '@planif/core/perenne-de-recolte';
import { sql } from 'drizzle-orm';
import type { TransactionDb } from './references.ts';

type Ligne = Readonly<Record<string, string | null>>;

/**
 * `plantation` : id, espece_id, date_plantation (avant correction) et precision_date. `retiree` : supprimée par
 * ce lot, donc ses planches aussi ; elles se lisent quand même.
 */
export async function lireRecoltesDePlanches(tx: TransactionDb, plantation: Ligne, fermeId: string, retiree: boolean): Promise<readonly RecolteDePlantation[]> {
  const siennes = sql`o.plantation_id = ${plantation.id}::uuid AND (${retiree} OR o.supprime_le IS NULL)`;
  const occupations = await tx.execute<Ligne>(
    sql`SELECT o.plantation_id::text AS plantation_id, o.emplacement_id::text AS emplacement_id, o.prevu_du::text AS prevu_du, o.prevu_au::text AS prevu_au,
               o.reel_du::text AS reel_du, o.reel_au::text AS reel_au, p.espece_id::text AS espece_id, p.variete_id::text AS variete_id
        FROM occupation o JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id
        WHERE o.ferme_id = ${fermeId}::uuid
          AND o.emplacement_id IN (SELECT o.emplacement_id FROM occupation o WHERE o.ferme_id = ${fermeId}::uuid AND ${siennes})
          AND ((o.supprime_le IS NULL AND p.supprime_le IS NULL) OR (${siennes}))`,
  );
  if (occupations.rows.length === 0) return [];
  const planches = [...new Set(occupations.rows.map((o) => o.emplacement_id))];
  const recoltes = await tx.execute<Ligne>(
    sql`SELECT v.id::text AS id, v.date::text AS date, to_jsonb(v.emplacement_ids)::text AS emplacement_ids FROM evenements_en_vigueur v
        WHERE v.ferme_id = ${fermeId}::uuid AND v.type = 'recolte' AND v.serie_id IS NULL AND v.campagne_id IS NULL
          AND v.date >= ${plantation.date_plantation}::date AND v.emplacement_ids && ${sql.param(planches)}::uuid[]
        ORDER BY v.date, v.id`,
  );
  return recoltesDePlantation(plantation, recoltes.rows, occupations.rows);
}
