/**
 * T157 — ce que le journal du téléphone dit de la place : la lecture commune à Planches, la 3D, la voix et le
 * formulaire d'une série. La règle est dans le cœur (`occupationsReelles`) ; ici, seulement les lignes qu'elle
 * regarde :
 *   - les mises en place et arrachages des séries, avec leurs corrections et annulations ;
 *   - les récoltes datées après un arrachage noté, et celles d'une série sans mise en place notée ;
 *   - les corrections et annulations de récoltes.
 *
 * Deux lectures, même résultat. `lireJournalReel`, pour quelques séries, ouvre chaque saisie. `lireJournalDeFerme`,
 * pour toutes, ne le peut pas : sur la grande ferme, aller chercher 4 000 saisies éparpillées dans le journal
 * tenait la base deux secondes, et un « Fait » attendait derrière. Elle lit l'index `serie`, qui porte la série,
 * l'étape et la date, et n'ouvre que les saisies dont le reste compte : corrections et annulations, arrachages
 * et mises en place des séries récentes. Ailleurs, un arrachage
 * ancien vaut pour la seule planche de sa série, une mise en place ou une récolte pour toutes, comme l'appli les note.
 * Chaque réponse tient en un texte JSON : une ligne par saisie coûterait plus à passer du worker que la requête.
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

/** Quelques séries, par l'index serie ; paramètres : séries, ferme. */
const SQL_ACTES_DE = `SELECT ${LISTE} FROM evenement e WHERE e.serie_id IN (${DANS}) AND e.ferme_id = ? AND e.type = 'realise'`;
/** Récoltes datées après l'arrachage ; `LIMIT -1` et les `+` : SQLite part de la liste des arrachages et cherche chaque série dans l'index, au lieu de lire toutes les récoltes. */
const APRES_ARRACHAGE = `SELECT r.id FROM (SELECT json_extract(value, '$[0]') AS serie, json_extract(value, '$[1]') AS le FROM json_each(?) LIMIT -1) a JOIN evenement r ON r.serie_id = a.serie AND +r.ferme_id = ? AND +r.type = 'recolte' AND r.date > a.le`;
/**
 * Quelques séries, en UNE requête (un aller-retour vers le worker de la base coûte plus qu'elle) : leurs réalisés,
 * par l'index serie ; et les récoltes qui comptent, datées après le premier arrachage, ou d'une série sans mise en
 * place notée (jamais corrigée ni annulée), ou corrections et annulations. Paramètres : ferme, séries.
 */
const SQL_SERIES = `WITH voulues AS MATERIALIZED (SELECT value AS id FROM json_each(?2)),
  actes AS MATERIALIZED (SELECT e.id, e.serie_id, CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.etape') END AS etape, e.date, e.remplace_sorte, e.remplace_evenement_id
    FROM evenement e WHERE e.serie_id IN (SELECT id FROM voulues) AND e.ferme_id = ?1 AND e.type = 'realise'),
  arrachees AS MATERIALIZED (SELECT serie_id, MIN(date) AS le FROM actes WHERE etape = 'arrachage' GROUP BY serie_id),
  plantees AS MATERIALIZED (SELECT serie_id FROM actes WHERE etape NOT IN ('arrachage', 'semis_pepiniere') AND remplace_sorte IS NULL
    AND id NOT IN (SELECT remplace_evenement_id FROM actes WHERE remplace_evenement_id IS NOT NULL))
  SELECT ${LISTE} FROM evenement e WHERE e.id IN (
    SELECT id FROM actes
    UNION ALL SELECT r.id FROM (SELECT serie_id, le FROM arrachees LIMIT -1) a JOIN evenement r ON r.serie_id = a.serie_id AND +r.ferme_id = ?1 AND +r.type = 'recolte' AND r.date > a.le
    UNION ALL SELECT r.id FROM evenement r WHERE r.serie_id IN (SELECT id FROM voulues WHERE id NOT IN (SELECT serie_id FROM plantees)) AND r.ferme_id = ?1 AND r.type = 'recolte'
    UNION ALL SELECT r.id FROM evenement r WHERE r.serie_id IN (SELECT id FROM voulues) AND r.ferme_id = ?1 AND r.type = 'recolte' AND r.remplace_sorte IS NOT NULL)`;

// ── Toute la ferme ───────────────────────────────────────────────────────────────────────────

/** Mises en place et arrachages jamais corrigés eux-mêmes, dans l'index seul ; paramètres : séries, ferme. */
const SQL_DATES = `SELECT json_group_array(json_array(serie_id, etape, date)) AS saisies FROM (
    SELECT e.serie_id, json_extract(e.detail, '$.etape') AS etape, e.date FROM evenement e
    WHERE e.serie_id IN (${DANS}) AND e.ferme_id = ? AND e.type = 'realise' AND e.remplace_sorte IS NULL AND json_valid(e.detail)) WHERE etape <> 'semis_pepiniere'`;
/** Corrections et annulations de la ferme, et les saisies qu'elles visent ; paramètres : ferme, ferme, ferme. */
const SQL_CHAINES = `SELECT ${LISTE} FROM evenement e WHERE e.id IN (
    SELECT r.id FROM evenement r WHERE r.remplace_evenement_id >= '' AND +r.ferme_id = ?
    UNION ALL SELECT r.remplace_evenement_id FROM evenement r WHERE r.remplace_evenement_id >= '' AND +r.ferme_id = ?) AND +e.ferme_id = ? AND +e.type IN ('realise', 'recolte')`;
/** Première récolte de chaque série, ou toutes, dans l'index seul ; paramètres : séries, ferme. */
const sqlDatesRecoltes = (toutes: boolean) => `SELECT json_group_array(json_array(serie_id, NULL, date)) AS saisies FROM (
    SELECT e.serie_id, ${toutes ? 'e.date' : 'MIN(e.date)'} AS date FROM evenement e
    WHERE e.serie_id IN (${DANS}) AND e.ferme_id = ? AND e.type = 'recolte' AND e.remplace_sorte IS NULL${toutes ? '' : ' GROUP BY e.serie_id'})`;
/** Récoltes datées après l'arrachage ; paramètres : [série, premier arrachage][], ferme. */
const SQL_RECOLTES_APRES = `SELECT ${LISTE} FROM evenement e WHERE e.id IN (${APRES_ARRACHAGE})`;

/**
 * Quelques planches, en une requête, dans l'index seul autant que possible : au lancement, chaque saisie ouverte
 * est une page à aller chercher (228 pour le début du plan de T07, un quart de seconde). Ne s'ouvrent que les
 * séries arrachées ou sur plusieurs planches, et leurs corrections : une correction ou une annulation garde la série
 * de la saisie visée (T10d). Celles de toute la ferme pesaient 1 Mo par lot sur la grande. Paramètres : ferme, planches.
 */
const SQL_PLANCHES = `WITH ici AS MATERIALIZED (SELECT DISTINCT serie_id AS id FROM occupation WHERE emplacement_id IN (${DANS.replace('?', '?2')}) AND +ferme_id = ?1 AND serie_id IS NOT NULL AND supprime_le IS NULL),
  voulues AS MATERIALIZED (SELECT serie_id AS id, MIN(emplacement_id) AS planche, COUNT(DISTINCT emplacement_id) AS n FROM occupation WHERE ferme_id = ?1 AND serie_id IN (SELECT id FROM ici) AND supprime_le IS NULL GROUP BY serie_id),
  dates AS MATERIALIZED (SELECT e.serie_id, e.type, CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.etape') END AS etape, e.date
    FROM evenement e WHERE e.serie_id IN (SELECT id FROM voulues) AND e.ferme_id = ?1 AND e.type IN ('realise', 'recolte') AND e.remplace_sorte IS NULL),
  chaines AS MATERIALIZED (SELECT e.id, e.remplace_evenement_id FROM evenement e WHERE e.serie_id IN (SELECT id FROM voulues) AND e.ferme_id = ?1 AND e.type IN ('realise', 'recolte') AND e.remplace_sorte IS NOT NULL),
  ouvertes AS MATERIALIZED (SELECT id FROM voulues WHERE n > 1 UNION SELECT serie_id FROM dates WHERE etape = 'arrachage')
  SELECT json_array(
    json((SELECT json_group_array(json_array(d.serie_id, CASE d.type WHEN 'realise' THEN d.etape END, d.date, v.planche)) FROM dates d JOIN voulues v ON v.id = d.serie_id
      WHERE d.serie_id NOT IN (SELECT id FROM ouvertes) AND (d.type = 'recolte' OR d.etape <> 'semis_pepiniere'))),
    json((SELECT ${LISTE.replace(' AS saisies', '')} FROM evenement e WHERE e.id IN (
      SELECT id FROM chaines UNION ALL SELECT remplace_evenement_id FROM chaines
      UNION ALL SELECT r.id FROM evenement r WHERE r.serie_id IN (SELECT id FROM ouvertes) AND r.ferme_id = ?1 AND r.type IN ('realise', 'recolte')
    ) AND +e.ferme_id = ?1 AND +e.type IN ('realise', 'recolte')))) AS saisies`;

/** Au-delà, une série finie est ancienne : ses saisies ne s'ouvrent plus. */
const JOURS_RECENTS = 60;
/** Séries par requête : la base n'a qu'une connexion, une saisie passe entre deux (mesuré à froid, grande ferme : 0,35 s pour 1 000 séries). */
const SERIES_PAR_LOT = 250;

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');

type LigneLue = readonly (string | null)[];

function versSaisies(lues: string | readonly LigneLue[], fermeId: string): SaisieDeCulture[] {
  return (typeof lues === 'string' ? (JSON.parse(lues) as readonly LigneLue[]) : lues).map(([id, serieId, type, etape, date, horodatage, planches, sorte, remplace]) => {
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

const lecteur = (porte: PorteDonnees) => async (sql: string, parametres: readonly unknown[]): Promise<string> => (await porte.lire<{ readonly saisies: string | null }>(sql, parametres))[0]?.saisies ?? '[]';

/** Premier arrachage de chaque série, et séries mises en place par une saisie que rien n'a corrigée ni annulée (sinon, les récoltes le diront). */
function reperes(saisies: readonly SaisieDeCulture[]): { readonly arrachages: ReadonlyMap<string, string>; readonly plantees: ReadonlySet<string> } {
  const arrachages = new Map<string, string>();
  const plantees = new Set<string>();
  const visees = new Set(saisies.map((s) => s.remplaceEvenementId));
  for (const s of saisies) {
    if (s.etape === 'arrachage') {
      if (!(s.date >= (arrachages.get(s.serieId) ?? '9999'))) arrachages.set(s.serieId, s.date);
    } else if (s.type === 'realise' && s.etape !== 'semis_pepiniere' && s.remplaceSorte === null && !visees.has(s.id)) plantees.add(s.serieId);
  }
  return { arrachages, plantees };
}

/** Le journal de quelques séries. */
export async function lireJournalReel(porte: PorteDonnees, fermeId: string, ids: readonly string[]): Promise<JournalReel> {
  if (ids.length === 0) return JOURNAL_VIDE;
  const cle = await lecteur(porte)(SQL_SERIES, [fermeId, JSON.stringify(ids)]);
  return { saisies: versSaisies(cle, fermeId), cle };
}

type Ligne = Readonly<Record<string, unknown>>;
/** Saisie lue dans l'index seul : pas d'identifiant connu. */
const SANS_ID = '~';
export const saisieOuverte = (id: string): boolean => !id.startsWith(SANS_ID);

type LueDansIndex = readonly [serieId: string, etape: EtapeRealisee | null, date: string, planche?: string];

/** Les saisies lues dans l'index seul, moins celles que `chaines` dit corrigées ou annulées depuis. `planchesDe` : toutes celles de la série. */
function sansRemplacees(fermeId: string, chaines: readonly SaisieDeCulture[]): (lues: readonly LueDansIndex[], planchesDe: (serieId: string, planche: string | undefined) => readonly string[]) => SaisieDeCulture[] {
  const remplacees = new Map<string, number>();
  const cleDe = (serie: string, etape: string | null, date: string) => `${serie}|${etape ?? ''}|${date}`;
  for (const s of chaines) if (s.remplaceSorte === null) remplacees.set(cleDe(s.serieId, s.etape, s.date), (remplacees.get(cleDe(s.serieId, s.etape, s.date)) ?? 0) + 1);
  return (lues, planchesDe) =>
    lues.flatMap(([serieId, etape, date, planche], i): SaisieDeCulture[] => {
      const cle = cleDe(serieId, etape, date);
      const n = remplacees.get(cle) ?? 0;
      if (n > 0) {
        remplacees.set(cle, n - 1);
        return [];
      }
      // Un arrachage n'est pris ici que si la série n'a qu'une planche.
      return [{ id: `${SANS_ID}${cle}|${String(i)}`, fermeId, serieId, type: etape === null ? 'recolte' : 'realise', etape, date, horodatage: '', emplacementIds: planchesDe(serieId, planche), remplaceSorte: null, remplaceEvenementId: null }];
    });
}

/** Le journal des séries de quelques planches, un lot par requête : part en même temps que la lecture de leurs occupations, sans l'attendre. */
export async function lireJournalDesPlanches(porte: PorteDonnees, fermeId: string, lots: readonly (readonly string[])[]): Promise<JournalReel> {
  const lus = await Promise.all(lots.map((lot) => lecteur(porte)(SQL_PLANCHES, [fermeId, JSON.stringify(lot)])));
  const saisies = lus.flatMap((texteLu) => {
    const [dates = [], ouvertes = []] = JSON.parse(texteLu) as readonly [(readonly LueDansIndex[])?, (readonly LigneLue[])?];
    const chaines = versSaisies(ouvertes, fermeId);
    return [...chaines, ...sansRemplacees(fermeId, chaines)(dates, (_, planche) => (planche === undefined ? [] : [planche]))];
  });
  // Une série sur deux lots, une correction : lues deux fois, gardées une.
  return { saisies: [...new Map(saisies.map((s) => [s.id, s])).values()], cle: lus.join('\n') };
}

/** Le journal de toute la ferme. `occupations` : les siennes (serie_id, emplacement_id, prevu_au). `patienter` : attendu avant chaque requête, pour laisser passer plus pressé. */
export async function lireJournalDeFerme(porte: PorteDonnees, fermeId: string, occupations: Promise<readonly Ligne[]> | readonly Ligne[], patienter: () => Promise<void> = () => Promise.resolve()): Promise<JournalReel> {
  const planches = new Map<string, string[]>();
  const limite = new Date();
  limite.setDate(limite.getDate() - JOURS_RECENTS);
  const recent = limite.toISOString().slice(0, 10);
  const recentes = new Set<string>();
  for (const { serie_id: serie, emplacement_id: planche, prevu_au: fin } of await occupations) {
    if (typeof serie !== 'string' || typeof planche !== 'string') continue;
    const siennes = planches.get(serie);
    if (siennes === undefined) planches.set(serie, [planche]);
    else if (!siennes.includes(planche)) siennes.push(planche);
    if (typeof fin !== 'string' || fin >= recent) recentes.add(serie);
  }
  if (planches.size === 0) return JOURNAL_VIDE;
  const lireUn = lecteur(porte);
  const lire = async (sql: string, parametres: readonly unknown[]): Promise<string> => {
    await patienter();
    return lireUn(sql, parametres);
  };
  const cles: string[] = [];
  /** Une requête par lot de séries, l'une après l'autre. */
  const parLots = async (sql: string, liste: readonly unknown[]): Promise<readonly string[]> => {
    const textes: string[] = [];
    for (let i = 0; i < liste.length; i += SERIES_PAR_LOT) textes.push(await lire(sql, [JSON.stringify(liste.slice(i, i + SERIES_PAR_LOT)), fermeId]));
    cles.push(...textes);
    return textes;
  };

  const texteChaines = await lire(SQL_CHAINES, [fermeId, fermeId, fermeId]);
  cles.push(texteChaines);
  const chaines = versSaisies(texteChaines, fermeId);
  const dansIndex = sansRemplacees(fermeId, chaines);
  const depuisIndex = (textes: readonly string[]) => dansIndex(textes.flatMap((t) => JSON.parse(t) as readonly LueDansIndex[]), (serieId) => planches.get(serieId) ?? []);

  const ids = [...planches.keys()];
  const lues = depuisIndex(await parLots(SQL_DATES, ids));
  // À ouvrir : leurs planches comptent (plusieurs, ou une série encore d'actualité).
  const aOuvrir = [...new Set(lues.flatMap((s) => ((planches.get(s.serieId)?.length ?? 0) > 1 ? s.etape === 'arrachage' || recentes.has(s.serieId) : s.etape === 'arrachage' && recentes.has(s.serieId)) ? [s.serieId] : []))];
  const ouvertes = new Set(aOuvrir);
  const actes = [...chaines, ...lues.filter((s) => !ouvertes.has(s.serieId)), ...(await parLots(SQL_ACTES_DE, aOuvrir)).flatMap((t) => versSaisies(t, fermeId))];

  const { arrachages, plantees } = reperes(actes);
  const apres = (await parLots(SQL_RECOLTES_APRES, [...arrachages])).flatMap((t) => versSaisies(t, fermeId));
  const corrigees = new Set(chaines.flatMap((s) => (s.type === 'recolte' ? [s.serieId] : [])));
  const sansPose = ids.filter((id) => !plantees.has(id));
  const premieres = depuisIndex([...(await parLots(sqlDatesRecoltes(false), sansPose.filter((id) => !corrigees.has(id)))), ...(await parLots(sqlDatesRecoltes(true), sansPose.filter((id) => corrigees.has(id))))]);
  const uniques = new Map([...actes, ...apres, ...premieres].map((s) => [s.id, s]));
  return { saisies: [...uniques.values()], cle: cles.join('\n') };
}

/** Séries des lignes d'occupation, une fois chacune. */
export const seriesDe = (occupations: readonly Readonly<Record<string, unknown>>[]): readonly string[] => [...new Set(occupations.flatMap((o) => (typeof o.serie_id === 'string' ? [o.serie_id] : [])))];

/** Les occupations avec leur période réelle. `statuts` : [série, statut], pour les séries terminées ou abandonnées. */
export function avecJournal(occupations: readonly Occupation[], journal: JournalReel, aujourdhui: string, statuts: Iterable<readonly [string, unknown]>, emplacements: Iterable<Emplacement>): readonly Occupation[] {
  const closes = new Set<string>();
  for (const [id, statut] of statuts) if (serieClose(statut)) closes.add(id);
  return occupationsReelles({ occupations, journal: journal.saisies, aujourdhui, closes, emplacements });
}
