/**
 * T178 — les récoltes sans série ni campagne ne disent que leurs planches. Un lot qui supprime ou redate une
 * plantation ne doit en laisser aucune sans culture : jugé par le cœur (`recoltesDePlantation`), la même
 * fonction qu'au téléphone (apps/web, plantation/ecritures.ts), sur l'état que laisse le lot entier.
 *
 * Une date d'arrachage avancée avant une récolte n'est PAS jugée ici, seulement au téléphone : les téléphones pas
 * encore mis à jour l'envoient de bonne foi, et leur lot serait refusé.
 *
 * Toute lecture est filtrée par la ferme de la plantation, déjà vérifiée par l'appelant.
 */
import { recoltesDePlantation } from '@planif/core/perenne-de-recolte';
import { sql } from 'drizzle-orm';
import type { TransactionDb } from './references.ts';

type Ligne = Readonly<Record<string, string | null>>;
const texteOuNul = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** `avant` : les occupations de la plantation, telles qu'avant le lot. Rend le jour d'une récolte qui n'aurait plus de culture, ou null. */
export async function recoltePerdue(tx: TransactionDb, avant: readonly Readonly<Record<string, unknown>>[], fermeId: string): Promise<string | null> {
  const siennes = avant.map((o): Ligne => Object.fromEntries(['plantation_id', 'emplacement_id', 'prevu_du', 'prevu_au', 'reel_du', 'reel_au'].map((c) => [c, texteOuNul(o[c])])));
  const [depuis] = siennes.map((o) => o.reel_du ?? o.prevu_du ?? '').sort();
  if (depuis === undefined) return null;
  const planches = [...new Set(siennes.map((o) => o.emplacement_id))];
  const recoltes = await tx.execute<Ligne>(
    sql`SELECT v.id::text AS id, v.date::text AS date, to_jsonb(v.emplacement_ids)::text AS emplacement_ids FROM evenements_en_vigueur v
        WHERE v.ferme_id = ${fermeId}::uuid AND v.type = 'recolte' AND v.serie_id IS NULL AND v.campagne_id IS NULL
          AND v.date >= ${depuis}::date AND v.emplacement_ids && ${sql.param(planches)}::uuid[]
        ORDER BY v.date, v.id`,
  );
  if (recoltes.rows.length === 0) return null;
  const apres = await tx.execute<Ligne>(
    sql`SELECT o.plantation_id::text AS plantation_id, o.emplacement_id::text AS emplacement_id, o.prevu_du::text AS prevu_du, o.prevu_au::text AS prevu_au,
               o.reel_du::text AS reel_du, o.reel_au::text AS reel_au, p.espece_id::text AS espece_id
        FROM occupation o JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id AND p.supprime_le IS NULL
        WHERE o.ferme_id = ${fermeId}::uuid AND o.emplacement_id = ANY(${sql.param(planches)}::uuid[]) AND o.supprime_le IS NULL`,
  );
  return recoltesDePlantation(recoltes.rows, siennes, apres.rows).perdues[0]?.date ?? null;
}
