/**
 * T157 — la porte range les dates réelles : après les ordres, dans leur transaction, `occupation.reel_du` et
 * `reel_au` des seules séries touchées suivent leur journal, par la règle du cœur (`datesARanger`). Les écrans n'ont
 * donc que l'occupation à lire, hors ligne compris. Le serveur refait le calcul à la réception et fait foi
 * (apps/api/src/sync/dates-reelles.ts) : ce qui part d'ici n'est jamais cru, ni refusé.
 *
 * Séries touchées : celles des réalisés et récoltes que la transaction a écrits, et celles des occupations écrites,
 * d'après la file d'envoi `ps_crud`. Sans elle (base mémoire des tests), les occupations se comparent avant et après.
 */
import { datesARanger, type DateCalendaire, type EtapeRealisee, type Id, type OccupationARanger, type SaisieDeCulture } from '@planif/core';
import type { OrdreEcriture, TransactionLocale } from './types.ts';

type Lire = <T>(sql: string, parametres?: readonly unknown[]) => Promise<T[]>;

/** Un ordre qui nomme l'occupation peut en changer une. */
export const NOMME_OCCUPATION = /occupation/i;

/** Les occupations avant les ordres, quand rien d'autre ne dira lesquelles ont changé. */
export type EtatOccupations = ReadonlyMap<string, { readonly serie_id: string | null; readonly etat: string }>;

export async function etatOccupations(lire: Lire, fermeId: string): Promise<EtatOccupations> {
  const lignes = await lire<{ id: string; serie_id: string | null; etat: string }>('SELECT id, serie_id, json_array(emplacement_id, prevu_du, supprime_le, reel_du, reel_au) AS etat FROM occupation WHERE ferme_id = ?', [fermeId]);
  return new Map(lignes.map((l) => [l.id, l]));
}

/** Occupations changées depuis `avant`. */
export async function occupationsChangees(lire: Lire, fermeId: string, avant: EtatOccupations): Promise<number> {
  let n = 0;
  for (const [id, l] of await etatOccupations(lire, fermeId)) if (avant.get(id)?.etat !== l.etat) n++;
  return n;
}

/** Séries des occupations écrites par la transaction : d'après `ps_crud` au-delà de `depuis`, ou par comparaison avec `avant`. */
export async function seriesDesOccupations(lire: Lire, fermeId: string, repere: { readonly crud: number } | { readonly avant: EtatOccupations }): Promise<readonly string[]> {
  if ('avant' in repere) {
    const series = new Set<string>();
    for (const [id, l] of await etatOccupations(lire, fermeId)) {
      const vu = repere.avant.get(id);
      if (l.serie_id !== null && (vu?.serie_id !== l.serie_id || vu.etat !== l.etat)) series.add(l.serie_id);
    }
    return [...series];
  }
  const lignes = await lire<{ serie_id: string }>(
    `SELECT DISTINCT serie_id FROM occupation WHERE id IN (SELECT json_extract(data, '$.id') FROM ps_crud
       WHERE id > ? AND json_extract(data, '$.type') = 'occupation' AND json_extract(data, '$.op') IN ('PUT', 'PATCH'))
       AND +ferme_id = ? AND serie_id IS NOT NULL`,
    [repere.crud, fermeId],
  );
  return lignes.map((l) => l.serie_id);
}

interface LigneSaisie {
  readonly id: string;
  readonly serie_id: string;
  readonly type: SaisieDeCulture['type'];
  readonly etape: string | null;
  readonly date: string;
  readonly horodatage: string;
  readonly emplacement_ids: string | null;
  readonly remplace_sorte: SaisieDeCulture['remplaceSorte'];
  readonly remplace_evenement_id: string | null;
}

/** Une liste illisible : une saisie sans planche, qui ne libère rien. */
function planches(v: string | null): readonly string[] {
  try {
    const l: unknown = JSON.parse(v ?? '[]');
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Les réalisés et récoltes de ces séries, ou leurs `seulement` arrachages, corrections et annulations comprises, par l'index `serie` ; jamais toute la ferme. */
export async function lireSaisies(lire: Lire, fermeId: string, series: readonly string[], seulement?: 'arrachage'): Promise<readonly SaisieDeCulture[]> {
  if (series.length === 0) return [];
  const lignes = await lire<LigneSaisie>(
    `SELECT e.id, e.serie_id, e.type, CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.etape') END AS etape, e.date, e.horodatage, e.emplacement_ids, e.remplace_sorte, e.remplace_evenement_id
     FROM evenement e WHERE e.serie_id IN (SELECT value FROM json_each(?)) AND e.ferme_id = ? AND ${seulement === undefined ? "e.type IN ('realise', 'recolte')" : "e.type = 'realise' AND json_valid(e.detail) AND json_extract(e.detail, '$.etape') = 'arrachage'"}`,
    [JSON.stringify(series), fermeId],
  );
  return lignes.map((l) => ({
    id: l.id,
    fermeId,
    serieId: l.serie_id,
    type: l.type,
    etape: l.etape as EtapeRealisee | null,
    date: l.date,
    horodatage: l.horodatage,
    emplacementIds: planches(l.emplacement_ids),
    remplaceSorte: l.remplace_sorte,
    remplaceEvenementId: l.remplace_evenement_id,
  }));
}

interface LigneOccupation {
  readonly id: string;
  readonly emplacement_id: string;
  readonly serie_id: string;
  readonly prevu_du: string;
  readonly reel_du: string | null;
  readonly reel_au: string | null;
}

/**
 * Les ordres qui rangent les dates réelles de ces séries d'après leur journal ; aucun si elles le sont déjà. `place` :
 * lignes changées au plus. Une écriture par couple de dates : une série de vingt planches plantée le même jour n'en fait
 * qu'une. Aussi pour l'écran, quand une saisie d'avant T157 n'a jamais été rangée.
 */
export async function ordresDeRangement(lire: Lire, fermeId: string, series: readonly string[], place: number = Number.POSITIVE_INFINITY): Promise<readonly OrdreEcriture[]> {
  const journal = await lireSaisies(lire, fermeId, series);
  if (journal.length === 0) return [];
  const lignes = await lire<LigneOccupation>(
    `SELECT id, emplacement_id, serie_id, prevu_du, reel_du, reel_au FROM occupation
     WHERE ferme_id = ? AND serie_id IN (SELECT value FROM json_each(?)) AND supprime_le IS NULL`,
    [fermeId, JSON.stringify([...new Set(journal.map((s) => s.serieId))])],
  );
  const occupations = lignes.map(
    (l): OccupationARanger => ({
      id: l.id as Id<'Occupation'>,
      fermeId: fermeId as Id<'Ferme'>,
      supprimeLe: null,
      emplacementId: l.emplacement_id as Id<'Emplacement'>,
      occupant: { sorte: 'serie', serieId: l.serie_id as Id<'Serie'> },
      prevuDu: l.prevu_du as DateCalendaire,
    }),
  );
  const voulues = datesARanger(occupations, journal);
  const groupes = new Map<string, { readonly du: string | null; readonly au: string | null; readonly ids: string[] }>();
  let reste = place;
  for (const l of lignes) {
    const v = voulues.get(l.id);
    if (v === undefined || (v.du === (l.reel_du ?? null) && v.au === (l.reel_au ?? null))) continue;
    if (reste-- <= 0) break;
    const cle = `${v.du ?? ''}|${v.au ?? ''}`;
    const groupe = groupes.get(cle);
    if (groupe === undefined) groupes.set(cle, { ...v, ids: [l.id] });
    else groupe.ids.push(l.id);
  }
  return [...groupes.values()].map(({ du, au, ids }) => ({
    sql: 'UPDATE occupation SET reel_du = ?, reel_au = ? WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ?',
    parametres: [du, au, JSON.stringify(ids), fermeId],
  }));
}

/**
 * Range les dates réelles de ces séries, dans la transaction de la saisie. `place` : lignes que l'envoi peut encore
 * porter (le serveur refuse un lot de plus de 500). Au-delà, la synchro apportera ses dates, calculées de toute façon.
 */
export async function rangerDatesReelles(tx: TransactionLocale, fermeId: string, series: readonly string[], place: number): Promise<void> {
  for (const { sql, parametres } of await ordresDeRangement((q, p) => tx.getAll(q, p ?? []), fermeId, series, place)) await tx.execute(sql, parametres ?? []);
}
