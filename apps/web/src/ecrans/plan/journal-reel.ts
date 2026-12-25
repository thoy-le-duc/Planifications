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
 * Une correction ou une annulation garde la série de la saisie visée (T10d) : elle se cherche dans sa série.
 * Chaque réponse tient en un texte JSON : une ligne par saisie coûterait plus à passer du worker que la requête.
 *
 * Série déplacée après sa mise en place : la saisie ne vise plus aucune de ses planches. Elle reste plantée, du
 * jour noté, sur sa planche d'aujourd'hui (`PLANCHES`, `surLaSienne`) ; l'ancienne n'en garde rien, son occupation a été récrite.
 */
import { occupationsReelles, serieClose, type Emplacement, type EtapeRealisee, type Occupation, type SaisieDeCulture } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';

export interface JournalReel {
  readonly saisies: readonly SaisieDeCulture[];
  /** Le texte lu : deux lectures égales ne changent rien au plan. */
  readonly cle: string;
}

export const JOURNAL_VIDE: JournalReel = { saisies: [], cle: '' };

const ETAPE = `CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.etape') END`;
/** Les planches d'une saisie ; aucune (« toute la série ») pour la mise en place d'une série déplacée depuis. */
const PLANCHES = `CASE WHEN ${ETAPE} IN ('plantation', 'semis_direct') AND json_valid(e.emplacement_ids) AND NOT EXISTS (
    SELECT 1 FROM occupation o WHERE o.ferme_id = e.ferme_id AND o.serie_id = e.serie_id AND o.supprime_le IS NULL AND o.emplacement_id IN (SELECT value FROM json_each(e.emplacement_ids))) THEN '[]' ELSE e.emplacement_ids END`;
/** L'horodatage ne départage que des corrections : lu pour elles seules (un tiers de texte en moins). */
const liste = (planches: string) => `json_group_array(json_array(e.id, e.serie_id, e.type, ${ETAPE}, e.date, CASE WHEN e.remplace_sorte IS NOT NULL THEN e.horodatage END, ${planches}, e.remplace_sorte, e.remplace_evenement_id))`;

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
  SELECT ${liste(PLANCHES)} AS saisies FROM evenement e WHERE e.id IN (
    SELECT id FROM actes
    UNION ALL SELECT r.id FROM arrachees a CROSS JOIN evenement r ON r.serie_id = a.serie_id AND +r.ferme_id = ?1 AND +r.type = 'recolte' AND r.date > a.le
    UNION ALL SELECT r.id FROM evenement r WHERE r.serie_id IN (SELECT id FROM voulues WHERE id NOT IN (SELECT serie_id FROM plantees)) AND r.ferme_id = ?1 AND r.type = 'recolte'
    UNION ALL SELECT r.id FROM evenement r WHERE r.serie_id IN (SELECT id FROM voulues) AND r.ferme_id = ?1 AND r.type = 'recolte' AND r.remplace_sorte IS NOT NULL)`;

// ── Toute la ferme ───────────────────────────────────────────────────────────────────────────

/** Ce qu'il faut ouvrir d'une série : rien, ses arrachages (récente, ou sur plusieurs planches), tout (les deux). */
const RIEN = 0;
const SI_ARRACHEE = 1;
const TOUT = 2;
/**
 * Un lot de séries, en une requête : [dates lues dans l'index seul, saisies ouvertes]. Les récoltes ne comptent que
 * pour une série récoltée après son arrachage, ou sans mise en place sûre (une correction laisse le doute). `CROSS JOIN` et les `+` :
 * SQLite part de la petite liste, au lieu de parcourir tout le journal. Paramètres : ferme, [série, quoi ouvrir][].
 */
const SQL_LOT = `WITH voulues AS MATERIALIZED (SELECT json_extract(value, '$[0]') AS id, json_extract(value, '$[1]') AS ouvrir FROM json_each(?2)),
  lues AS MATERIALIZED (SELECT e.serie_id, e.type, ${ETAPE} AS etape, e.date, e.remplace_sorte IS NOT NULL AS remplace
    FROM evenement e WHERE e.serie_id IN (SELECT id FROM voulues) AND e.ferme_id = ?1 AND e.type IN ('realise', 'recolte')),
  arrachees AS MATERIALIZED (SELECT serie_id, MIN(date) AS le FROM lues WHERE type = 'realise' AND etape = 'arrachage' GROUP BY serie_id),
  posees AS MATERIALIZED (SELECT serie_id FROM lues WHERE type = 'realise' GROUP BY serie_id HAVING MAX(remplace) = 0 AND MAX(etape IN ('plantation', 'semis_direct')) = 1),
  recoltees AS MATERIALIZED (SELECT id FROM voulues WHERE id NOT IN (SELECT serie_id FROM posees)
    UNION SELECT l.serie_id FROM lues l JOIN arrachees a ON a.serie_id = l.serie_id WHERE l.type = 'recolte' AND l.date > a.le),
  ouvertes AS MATERIALIZED (SELECT id FROM voulues WHERE ouvrir = ${String(TOUT)} UNION SELECT v.id FROM voulues v JOIN arrachees a ON a.serie_id = v.id WHERE v.ouvrir = ${String(SI_ARRACHEE)}),
  corrigees AS MATERIALIZED (SELECT DISTINCT serie_id, type FROM lues WHERE remplace AND (type = 'realise' OR serie_id IN (SELECT id FROM recoltees))),
  chaines AS MATERIALIZED (SELECT r.id, r.remplace_evenement_id FROM corrigees c CROSS JOIN evenement r ON r.serie_id = c.serie_id AND +r.ferme_id = ?1 AND +r.type = c.type WHERE r.remplace_sorte IS NOT NULL),
  aouvrir AS MATERIALIZED (
      SELECT id FROM chaines UNION ALL SELECT remplace_evenement_id FROM chaines
      UNION ALL SELECT r.id FROM evenement r WHERE r.serie_id IN (SELECT id FROM ouvertes) AND r.ferme_id = ?1 AND r.type = 'realise'
      UNION ALL SELECT r.id FROM evenement r WHERE r.serie_id IN (SELECT o.id FROM ouvertes o WHERE o.id NOT IN (SELECT serie_id FROM posees)) AND r.ferme_id = ?1 AND r.type = 'recolte'
      UNION ALL SELECT r.id FROM arrachees a CROSS JOIN evenement r ON a.serie_id IN (SELECT id FROM ouvertes) AND r.serie_id = a.serie_id AND +r.ferme_id = ?1 AND +r.type = 'recolte' AND r.date > a.le)
  SELECT json_array(
    json((SELECT json_group_array(json_array(serie_id, CASE type WHEN 'realise' THEN etape END, date)) FROM lues
      WHERE NOT remplace AND serie_id NOT IN (SELECT id FROM ouvertes) AND CASE type WHEN 'realise' THEN etape <> 'semis_pepiniere' ELSE serie_id IN (SELECT id FROM recoltees) END)),
    json((SELECT ${liste('e.emplacement_ids')} FROM evenement e WHERE e.id IN (SELECT id FROM aouvrir) AND +e.ferme_id = ?1 AND +e.type IN ('realise', 'recolte')))) AS saisies`;

/** Au-delà, une série finie est ancienne : ses saisies ne s'ouvrent plus. */
const JOURS_RECENTS = 60;
/** Séries par requête : la base n'a qu'une connexion, une saisie passe entre deux (mesuré à froid, grande ferme : 0,35 s pour 1 000 séries). */
const SERIES_PAR_LOT = 500;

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

type LueDansIndex = readonly [serieId: string, etape: EtapeRealisee | null, date: string];

/** Les saisies lues dans l'index seul, moins celles que `chaines` dit corrigées ou annulées depuis ; sur toutes les planches de leur série. */
function sansRemplacees(fermeId: string, lues: readonly LueDansIndex[], chaines: readonly SaisieDeCulture[], planches: ReadonlyMap<string, readonly string[]>): SaisieDeCulture[] {
  const remplacees = new Map<string, number>();
  const cleDe = (serie: string, etape: string | null, date: string) => `${serie}|${etape ?? ''}|${date}`;
  for (const s of chaines) if (s.remplaceSorte === null) remplacees.set(cleDe(s.serieId, s.etape, s.date), (remplacees.get(cleDe(s.serieId, s.etape, s.date)) ?? 0) + 1);
  return lues.flatMap(([serieId, etape, date], i): SaisieDeCulture[] => {
    const cle = cleDe(serieId, etape, date);
    const n = remplacees.get(cle) ?? 0;
    if (n > 0) {
      remplacees.set(cle, n - 1);
      return [];
    }
    return [{ id: `${SANS_ID}${cle}|${String(i)}`, fermeId, serieId, type: etape === null ? 'recolte' : 'realise', etape, date, horodatage: '', emplacementIds: planches.get(serieId) ?? [], remplaceSorte: null, remplaceEvenementId: null }];
  });
}

/** La mise en place d'une série déplacée depuis vaut pour ses planches d'aujourd'hui (voir `PLANCHES`). */
const surLaSienne = (s: SaisieDeCulture, siennes: readonly string[]): SaisieDeCulture =>
  (s.etape === 'plantation' || s.etape === 'semis_direct') && !s.emplacementIds.some((p) => siennes.includes(p)) ? { ...s, emplacementIds: [] } : s;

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
  const lire = lecteur(porte);
  // Leurs planches comptent (plusieurs, ou une série encore d'actualité).
  const voulues = [...planches].map(([id, siennes]) => [id, siennes.length > 1 ? (recentes.has(id) ? TOUT : SI_ARRACHEE) : recentes.has(id) ? SI_ARRACHEE : RIEN] as const);
  const cles: string[] = [];
  const dates: LueDansIndex[] = [];
  const parId = new Map<string, SaisieDeCulture>();
  for (let i = 0; i < voulues.length; i += SERIES_PAR_LOT) {
    await patienter();
    const lu = await lire(SQL_LOT, [fermeId, JSON.stringify(voulues.slice(i, i + SERIES_PAR_LOT))]);
    cles.push(lu);
    const [datees = [], ouvertes = []] = JSON.parse(lu) as readonly [(readonly LueDansIndex[])?, (readonly LigneLue[])?];
    for (const d of datees) dates.push(d);
    for (const s of versSaisies(ouvertes, fermeId)) parId.set(s.id, surLaSienne(s, planches.get(s.serieId) ?? []));
  }
  const chaines = [...parId.values()];
  const saisies = [...chaines, ...sansRemplacees(fermeId, dates, chaines, planches)];
  // Une correction d'une autre série que la saisie visée (l'appli n'en écrit pas) : ces séries se lisent saisie par saisie.
  const croisees = new Set<string>();
  for (const s of chaines) {
    const vise = s.remplaceEvenementId === null ? undefined : parId.get(s.remplaceEvenementId);
    if (vise !== undefined && vise.serieId !== s.serieId) croisees.add(s.serieId).add(vise.serieId);
  }
  if (croisees.size === 0) return { saisies, cle: cles.join('\n') };
  const relues = await lireJournalReel(porte, fermeId, [...croisees]);
  return { saisies: [...saisies.filter((s) => !croisees.has(s.serieId)), ...relues.saisies], cle: `${cles.join('\n')}\n${relues.cle}` };
}

/** Séries des lignes d'occupation, une fois chacune. */
export const seriesDe = (occupations: readonly Readonly<Record<string, unknown>>[]): readonly string[] => [...new Set(occupations.flatMap((o) => (typeof o.serie_id === 'string' ? [o.serie_id] : [])))];

/** Les occupations avec leur période réelle. `statuts` : [série, statut], pour les séries terminées ou abandonnées. */
export function avecJournal(occupations: readonly Occupation[], journal: JournalReel, aujourdhui: string, statuts: Iterable<readonly [string, unknown]>, emplacements: Iterable<Emplacement>): readonly Occupation[] {
  const closes = new Set<string>();
  for (const [id, statut] of statuts) if (serieClose(statut)) closes.add(id);
  return occupationsReelles({ occupations, journal: journal.saisies, aujourdhui, closes, emplacements });
}
