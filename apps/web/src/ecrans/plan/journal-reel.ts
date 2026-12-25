/**
 * T157 — ce que le journal du téléphone dit de la place : la lecture commune à Planches, la 3D, la voix et le
 * formulaire d'une série. La règle est dans le cœur (`occupationsReelles`) ; ici, seulement les lignes qu'elle
 * regarde, sans parcourir les récoltes de la ferme :
 *   - les mises en place et arrachages des séries, avec leurs corrections et annulations ;
 *   - les récoltes datées après un arrachage noté, et la première d'une série sans mise en place notée ;
 *   - les corrections et annulations de récoltes.
 * Tout tient en deux lectures, chacune rendue en un seul texte JSON : une ligne par saisie coûterait, sur la
 * grande ferme, bien plus à faire passer du worker que la requête elle-même.
 */
import { occupationsReelles, serieClose, type Emplacement, type EtapeRealisee, type Occupation, type SaisieDeCulture } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';

export interface JournalReel {
  readonly saisies: readonly SaisieDeCulture[];
  /** Le texte lu : deux lectures égales ne changent rien au plan. */
  readonly cle: string;
}

export const JOURNAL_VIDE: JournalReel = { saisies: [], cle: '' };

/** L'horodatage ne départage que des corrections : lu pour elles seules (un tiers de texte en moins). */
const LISTE = `json_group_array(json_array(e.id, e.serie_id, e.type, CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.etape') END, e.date, CASE WHEN e.remplace_sorte IS NOT NULL THEN e.horodatage END, e.emplacement_ids, e.remplace_sorte, e.remplace_evenement_id)) AS saisies`;
const DANS = 'SELECT value FROM json_each(?)';

/** Toute la ferme, par l'index ferme_type ; paramètre : ferme. Un semis en pépinière n'occupe rien (gardé s'il corrige une autre étape). */
const SQL_ACTES = `SELECT ${LISTE} FROM evenement e WHERE e.ferme_id = ? AND e.type = 'realise' AND e.serie_id IS NOT NULL`;
/** Quelques séries, par l'index serie ; paramètres : séries, ferme. */
const SQL_ACTES_DE = `SELECT ${LISTE} FROM evenement e WHERE e.serie_id IN (${DANS}) AND e.ferme_id = ? AND e.type = 'realise'`;
/**
 * Récoltes, par l'index serie puis l'index remplacement ; paramètres : [série, premier arrachage][], ferme,
 * séries sans mise en place notée, ferme, ferme. `LIMIT -1` et les `+` : SQLite part alors de la liste des
 * arrachages et cherche chaque série dans l'index, au lieu de lire toutes les récoltes de la ferme.
 */
const SQL_RECOLTES = `SELECT ${LISTE} FROM evenement e WHERE e.id IN (
    SELECT r.id FROM (SELECT json_extract(value, '$[0]') AS serie, json_extract(value, '$[1]') AS le FROM json_each(?) LIMIT -1) a JOIN evenement r ON r.serie_id = a.serie AND +r.ferme_id = ? AND +r.type = 'recolte' AND r.date > a.le
    UNION ALL
    SELECT id FROM (SELECT r.id AS id, MIN(r.date) FROM evenement r WHERE r.serie_id IN (${DANS}) AND r.ferme_id = ? AND r.type = 'recolte' AND r.remplace_sorte IS NULL GROUP BY r.serie_id)
    UNION ALL
    SELECT r.id FROM evenement r WHERE r.remplace_evenement_id >= '' AND +r.ferme_id = ? AND +r.type = 'recolte')`;

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');

function versSaisies(json: string, fermeId: string): SaisieDeCulture[] {
  return (JSON.parse(json) as readonly (readonly (string | null)[])[]).map(([id, serieId, type, etape, date, horodatage, planches, sorte, remplace]) => {
    let emplacementIds: readonly string[] = [];
    try {
      const l: unknown = JSON.parse(planches ?? '[]');
      if (Array.isArray(l)) emplacementIds = l.filter((x): x is string => typeof x === 'string');
    } catch {
      // Liste illisible : une saisie sans planche, qui ne libère rien.
    }
    return {
      id: texte(id),
      fermeId,
      serieId: texte(serieId),
      type: type === 'recolte' ? 'recolte' : 'realise',
      etape: (etape ?? null) as EtapeRealisee | null,
      date: texte(date),
      horodatage: texte(horodatage),
      emplacementIds,
      remplaceSorte: sorte === 'correction' || sorte === 'annulation' ? sorte : null,
      remplaceEvenementId: remplace ?? null,
    };
  });
}

/**
 * Le journal de ces séries (celles des occupations lues). `toute` : ce sont celles de la ferme entière, ses
 * mises en place et arrachages se lisent alors sans attendre la liste.
 */
export async function lireJournalReel(porte: PorteDonnees, fermeId: string, series: Promise<readonly string[]> | readonly string[], toute = false): Promise<JournalReel> {
  const lire = async (sql: string, parametres: readonly unknown[]): Promise<string> => (await porte.lire<{ readonly saisies: string | null }>(sql, parametres))[0]?.saisies ?? '[]';
  const actesDeLaFerme = toute ? lire(SQL_ACTES, [fermeId]) : null;
  const ids = await series;
  if (ids.length === 0) {
    await actesDeLaFerme;
    return JOURNAL_VIDE;
  }
  const actes = await (actesDeLaFerme ?? lire(SQL_ACTES_DE, [JSON.stringify(ids), fermeId]));
  const saisies = versSaisies(actes, fermeId);
  const arrachages = new Map<string, string>();
  const plantees = new Set<string>();
  for (const s of saisies) {
    if (s.etape === 'arrachage') {
      if (!(s.date >= (arrachages.get(s.serieId) ?? '9999'))) arrachages.set(s.serieId, s.date);
    } else if (s.etape !== 'semis_pepiniere') plantees.add(s.serieId);
  }
  const recoltes = await lire(SQL_RECOLTES, [JSON.stringify([...arrachages]), fermeId, JSON.stringify(ids.filter((id) => !plantees.has(id))), fermeId, fermeId]);
  return { saisies: [...saisies, ...versSaisies(recoltes, fermeId)], cle: `${actes}\n${recoltes}` };
}

/** Séries des lignes d'occupation, une fois chacune. */
export const seriesDe = (occupations: readonly Readonly<Record<string, unknown>>[]): readonly string[] => [...new Set(occupations.flatMap((o) => (typeof o.serie_id === 'string' ? [o.serie_id] : [])))];

/** Les occupations avec leur période réelle. `statuts` : [série, statut], pour les séries terminées ou abandonnées. */
export function avecJournal(occupations: readonly Occupation[], journal: JournalReel, aujourdhui: string, statuts: Iterable<readonly [string, unknown]>, emplacements: Iterable<Emplacement>): readonly Occupation[] {
  const closes = new Set<string>();
  for (const [id, statut] of statuts) if (serieClose(statut)) closes.add(id);
  return occupationsReelles({ occupations, journal: journal.saisies, aujourdhui, closes, emplacements });
}
