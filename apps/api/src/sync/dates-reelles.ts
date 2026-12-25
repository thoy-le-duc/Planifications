/**
 * T157 — le serveur fait foi sur les dates réelles des séries (`occupation.reel_du`, `reel_au`). En fin de lot, chaque
 * série touchée, par un réalisé, une récolte ou une occupation, est recalculée depuis TOUTES ses saisies, par la règle
 * du cœur (`datesARanger`), la même qu'au téléphone. Contrat : dates-reelles.integration.test.ts.
 *
 * Ce que le téléphone envoie dans ces deux colonnes ne compte jamais pour une série, et ne refuse rien : un ancien
 * téléphone n'envoie que l'événement, un nouveau son calcul fait hors ligne, parfois dépassé. Une pérenne, elle,
 * garde les dates reçues (T154) : elles se saisissent.
 *
 * Tout se fait sous le verrou de la ferme (upload.ts) : deux téléphones qui notent la même série en même temps passent
 * l'un après l'autre, le second voit la saisie du premier.
 */
import { datesARanger, type DateCalendaire, type EtapeRealisee, type Id, type OccupationARanger, type SaisieDeCulture } from '@planif/core';
import { sql } from 'drizzle-orm';
import { estUuid } from '../auth/jetons.ts';
import type { TransactionDb } from './references.ts';

type Donnees = Readonly<Record<string, unknown>>;
const DATES_REELLES: ReadonlySet<string> = new Set(['reel_du', 'reel_au']);

/** Les données d'une occupation sans ses dates réelles, laissées à `avant` (null à la création). */
export const sansDatesReelles = (donnees: Donnees, avant: Donnees | null): Donnees => ({ ...donnees, reel_du: avant?.reel_du ?? null, reel_au: avant?.reel_au ?? null });

interface Ecriture {
  readonly op: string | null;
  readonly table: string;
  readonly id: string;
  readonly donnees: Donnees | null;
}

/** Création d'un réalisé ou d'une récolte d'une série : ses dates réelles se recalculent, sous le verrou de ferme. */
export const touchePlace = (e: Ecriture): boolean => e.op === 'PUT' && e.table === 'evenement' && typeof e.donnees?.serie_id === 'string' && (e.donnees.type === 'realise' || e.donnees.type === 'recolte');

/** Le lot à écrire, et les séries à recalculer sans autre écriture : le téléphone vient de les ranger. */
export interface LotTrie<E> {
  readonly ecritures: readonly E[];
  readonly aRecalculer: ReadonlySet<string>;
}

/**
 * Le lot sans les modifications d'occupations de série qui ne portent que des dates réelles : elles n'apprennent rien au
 * serveur. Écartées avant tout, elles ne peuvent pas entraîner dans un refus la saisie partie avec elles, quand
 * l'occupation a été supprimée entre-temps, ou n'est jamais arrivée ici (création refusée). Sans réalisé ni récolte
 * dans le lot, une occupation introuvable garde son refus. Celles d'une plantation restent.
 *
 * Elles disent pourtant une chose : le téléphone a rangé cette série. Si le lot ne la touche pas autrement (un arrachage
 * noté avant T157, rangé après coup), elle est à recalculer ici aussi, depuis son journal.
 */
export async function sansDatesDuTelephone<E extends Ecriture>(tx: Pick<TransactionDb, 'execute'>, ecritures: readonly E[], fermes: ReadonlySet<string>): Promise<LotTrie<E>> {
  const seules = ecritures.filter((e) => {
    const colonnes = Object.keys(e.donnees ?? {});
    return e.op === 'PATCH' && e.table === 'occupation' && estUuid(e.id) && colonnes.length > 0 && colonnes.every((c) => DATES_REELLES.has(c));
  });
  if (seules.length === 0) return { ecritures, aRecalculer: new Set() };
  const r = await tx.execute<{ id: string; serie_id: string | null }>(
    sql`SELECT id::text AS id, serie_id::text AS serie_id FROM occupation
        WHERE id = ANY(${sql.param([...new Set(seules.map((e) => e.id.toLowerCase()))])}::uuid[]) AND ferme_id = ANY(${sql.param([...fermes])}::uuid[])`,
  );
  const serieDe = new Map(r.rows.map((l) => [l.id, l.serie_id]));
  const avecSaisie = ecritures.some(touchePlace);
  const ecartees = new Set<E>(seules.filter((e) => {
    const serie = serieDe.get(e.id.toLowerCase());
    return serie === undefined ? avecSaisie : serie !== null;
  }));
  const reste = ecritures.filter((e) => !ecartees.has(e));
  const touchees = new Set(reste.map((e) => (typeof e.donnees?.serie_id === 'string' ? e.donnees.serie_id.toLowerCase() : '')));
  return { ecritures: reste, aRecalculer: new Set([...ecartees].flatMap((e) => serieDe.get(e.id.toLowerCase()) ?? []).filter((serie) => !touchees.has(serie))) };
}

/** Fermes de ces séries, parmi celles de l'utilisateur : à verrouiller avant de recalculer. */
export async function fermesDesSeries(tx: TransactionDb, series: ReadonlySet<string>, fermes: ReadonlySet<string>): Promise<readonly string[]> {
  if (series.size === 0) return [];
  const r = await tx.execute<{ ferme_id: string }>(sql`SELECT DISTINCT ferme_id::text AS ferme_id FROM serie WHERE id = ANY(${sql.param([...series])}::uuid[]) AND ferme_id = ANY(${sql.param([...fermes])}::uuid[])`);
  return r.rows.map((l) => l.ferme_id);
}

/** Une occupation dont les dates réelles viennent de changer ; `avant` : texte JSON de la ligne d'avant. */
export interface OccupationRangee {
  readonly id: string;
  readonly fermeId: string;
  readonly avant: string;
}

interface LigneSaisie extends Record<string, unknown> {
  readonly id: string;
  readonly ferme_id: string;
  readonly serie_id: string;
  readonly type: SaisieDeCulture['type'];
  readonly etape: string | null;
  readonly date: string;
  readonly horodatage: string;
  readonly emplacement_ids: readonly string[];
  readonly remplace_sorte: SaisieDeCulture['remplaceSorte'];
  readonly remplace_evenement_id: string | null;
}

interface LigneOccupation extends Record<string, unknown> {
  readonly id: string;
  readonly ferme_id: string;
  readonly emplacement_id: string;
  readonly serie_id: string;
  readonly prevu_du: string;
  readonly reel_du: string | null;
  readonly reel_au: string | null;
  readonly texte: string;
}

/** Recalcule ces séries ; rend les occupations changées, à historiser. Seulement les fermes de l'auteur, chacune avec ses saisies. */
export async function rangerDatesReelles(tx: TransactionDb, series: ReadonlySet<string>, fermes: ReadonlySet<string>, maintenant: Date): Promise<readonly OccupationRangee[]> {
  if (series.size === 0) return [];
  const [ids, siennes] = [sql.param([...series]), sql.param([...fermes])];
  // La ferme de la série : une saisie d'une autre ferme qui la désignerait ne compte pas.
  const saisies = await tx.execute<LigneSaisie>(
    sql`SELECT e.id::text AS id, e.ferme_id::text AS ferme_id, e.serie_id::text AS serie_id, e.type, e.detail->>'etape' AS etape, e.date::text AS date,
               to_char(e.horodatage AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS horodatage,
               to_json(e.emplacement_ids) AS emplacement_ids, e.remplace_sorte, e.remplace_evenement_id::text AS remplace_evenement_id
        FROM evenement e JOIN serie s ON s.id = e.serie_id AND s.ferme_id = e.ferme_id
        WHERE e.serie_id = ANY(${ids}::uuid[]) AND e.ferme_id = ANY(${siennes}::uuid[]) AND e.type IN ('realise', 'recolte')`,
  );
  if (saisies.rows.length === 0) return [];
  const occupations = await tx.execute<LigneOccupation>(
    sql`SELECT o.id::text AS id, o.ferme_id::text AS ferme_id, o.emplacement_id::text AS emplacement_id, o.serie_id::text AS serie_id,
               o.prevu_du::text AS prevu_du, o.reel_du::text AS reel_du, o.reel_au::text AS reel_au, to_jsonb(o)::text AS texte
        FROM occupation o WHERE o.serie_id = ANY(${ids}::uuid[]) AND o.ferme_id = ANY(${siennes}::uuid[]) AND o.supprime_le IS NULL ORDER BY o.id`,
  );
  const voulues = datesARanger(
    occupations.rows.map(
      (o): OccupationARanger => ({
        id: o.id as Id<'Occupation'>,
        fermeId: o.ferme_id as Id<'Ferme'>,
        supprimeLe: null,
        emplacementId: o.emplacement_id as Id<'Emplacement'>,
        occupant: { sorte: 'serie', serieId: o.serie_id as Id<'Serie'> },
        prevuDu: o.prevu_du as DateCalendaire,
      }),
    ),
    saisies.rows.map(
      (e): SaisieDeCulture => ({
        id: e.id,
        fermeId: e.ferme_id,
        serieId: e.serie_id,
        type: e.type,
        etape: e.etape as EtapeRealisee | null,
        date: e.date,
        horodatage: e.horodatage,
        emplacementIds: e.emplacement_ids,
        remplaceSorte: e.remplace_sorte,
        remplaceEvenementId: e.remplace_evenement_id,
      }),
    ),
  );
  const changees = occupations.rows.flatMap((o) => {
    const v = voulues.get(o.id);
    return v === undefined || (v.du === o.reel_du && v.au === o.reel_au) ? [] : [{ o, v }];
  });
  if (changees.length === 0) return [];
  await tx.execute(
    sql`UPDATE occupation o SET reel_du = r.du, reel_au = r.au, modifie_le = ${maintenant}::timestamptz
        FROM jsonb_to_recordset(${JSON.stringify(changees.map(({ o, v }) => ({ id: o.id, du: v.du, au: v.au })))}::jsonb) AS r(id uuid, du date, au date)
        WHERE o.id = r.id`,
  );
  return changees.map(({ o }) => ({ id: o.id, fermeId: o.ferme_id, avant: o.texte }));
}
