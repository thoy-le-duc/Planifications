/**
 * Lectures de la ferme pour l'agent (T104) : une fonction par outil, en SQL paramétré, toujours
 * filtrée par la ferme de la session (`ferme_id = $1` dans CHAQUE requête et sous-requête, et
 * sur chaque jointure). Aucune écriture : le serveur les appelle dans une transaction
 * READ ONLY, que Postgres refuserait de laisser écrire.
 *
 * Les lignes rendues ne portent que des données de la ferme que la synchro donne déjà à tout
 * membre actif (powersync/sync-config.yaml) : jamais d'e-mail, de code de connexion ni de jeton.
 * Les événements lus sont ceux en vigueur (vue `evenements_en_vigueur`) : une récolte ou un
 * traitement annulé, ou sa chaîne, n'y est jamais.
 */
import { completerRecoltes, sansCulture } from '@planif/core/outils';
import { lecteurPostgres } from './lecteur-outils.ts';
import { datesTravailPrevu, validerTravauxPrevus, type DateCalendaire, type DatesSerie, type ModeItineraire } from '@planif/core';
import type pg from 'pg';
import { listeCandidats, pageDeCandidats, trierEmplacements, type EmplacementCandidat, type ListeCandidats, type ZoneCandidate } from './candidats.ts';
import { TAILLE_PAGE } from './pagination.ts';
import { formeCode, formeZone, lireTexteEmplacement } from './texte-emplacement.ts';

export type Client = pg.PoolClient;
export type Ligne = Record<string, unknown>;

/** Une page de plus une ligne : la ligne de trop dit qu'il y a une suite (voir pageDe). */
const LIMITE = TAILLE_PAGE + 1;

/** Ligne sans ses valeurs nulles (réponses plus courtes pour l'agent). */
function sansNuls(l: Ligne): Ligne {
  return Object.fromEntries(Object.entries(l).filter(([, v]) => v !== null && v !== undefined));
}

// ── plan_de_la_ferme ────────────────────────────────────────────────────────────────────────

export async function lirePlan(c: Client, fermeId: string, decalage: number): Promise<Ligne[]> {
  const { rows } = await c.query<Ligne>(
    `SELECT type, id, nom, code, zone_id, zone_parente_id, sorte, longueur_m FROM (
       SELECT 1 AS rang, b.nom AS tri, ''::text AS tri2, b.id::text AS id, 'batiment' AS type, b.nom, NULL::text AS code,
              b.zone_id::text AS zone_id, NULL::text AS zone_parente_id, b.type AS sorte, b.longueur_m::float8 AS longueur_m
         FROM batiment b WHERE b.ferme_id = $1 AND b.supprime_le IS NULL
       UNION ALL
       SELECT 2, z.nom, '', z.id::text, 'zone', z.nom, NULL, NULL, z.zone_parente_id::text, z.type_abri, NULL
         FROM zone z WHERE z.ferme_id = $1 AND z.supprime_le IS NULL
       UNION ALL
       SELECT 3, z.nom, e.code, e.id::text, 'emplacement', NULL, e.code, e.zone_id::text, NULL, e.sorte, e.longueur_m::float8
         FROM emplacement e JOIN zone z ON z.id = e.zone_id AND z.ferme_id = $1 AND z.supprime_le IS NULL
        WHERE e.ferme_id = $1 AND e.supprime_le IS NULL
     ) t
     ORDER BY rang, tri, tri2, id
     LIMIT $2 OFFSET $3`,
    [fermeId, LIMITE, decalage],
  );
  return rows.map(sansNuls);
}

// ── series ──────────────────────────────────────────────────────────────────────────────────

export interface FiltreSeries {
  readonly zoneId: string | null;
  readonly emplacementId: string | null;
  readonly du: string | null;
  readonly au: string | null;
}

/** Emplacements (non supprimés) des occupations en cours de validité d'une série, triés. */
const EMPLACEMENTS_SERIE = `COALESCE((
  SELECT array_agg(DISTINCT o.emplacement_id::text ORDER BY o.emplacement_id::text)
    FROM occupation o
   WHERE o.ferme_id = $1 AND o.serie_id = s.id AND o.supprime_le IS NULL), '{}') AS emplacement_ids`;

/** Nom de l'espèce et de la variété d'une série (de la ferme, ou de la bibliothèque partagée). */
const NOMS_SERIE = `LEFT JOIN espece es ON es.id = s.espece_id AND (es.ferme_id = $1 OR es.ferme_id IS NULL)
  LEFT JOIN variete v ON v.id = s.variete_id AND (v.ferme_id = $1 OR v.ferme_id IS NULL)`;

/**
 * Séries non supprimées ; filtres : zone (et ses sous-zones), emplacement, et période : la série
 * est gardée quand [mise en place, fin de récolte] touche [du, au].
 */
export async function lireSeries(c: Client, fermeId: string, f: FiltreSeries, decalage: number): Promise<Ligne[]> {
  const { rows } = await c.query<Ligne>(
    `WITH RECURSIVE zones AS (
       SELECT z.id FROM zone z WHERE z.ferme_id = $1 AND z.id = $2::uuid AND z.supprime_le IS NULL
       UNION
       SELECT z.id FROM zone z JOIN zones p ON z.zone_parente_id = p.id WHERE z.ferme_id = $1 AND z.supprime_le IS NULL
     )
     SELECT s.id::text AS id, es.nom AS espece, v.nom AS variete, s.statut,
            s.prevu_semis_pepiniere::text AS prevu_semis_pepiniere, s.prevu_mise_en_place::text AS prevu_mise_en_place,
            s.prevu_debut_recolte::text AS prevu_debut_recolte, s.prevu_fin_recolte::text AS prevu_fin_recolte,
            s.longueur_m::float8 AS longueur_m, s.nombre_plants, ${EMPLACEMENTS_SERIE}
       FROM serie s ${NOMS_SERIE}
      WHERE s.ferme_id = $1 AND s.supprime_le IS NULL
        AND ($2::uuid IS NULL OR EXISTS (
              SELECT 1 FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = $1
               WHERE o.ferme_id = $1 AND o.serie_id = s.id AND o.supprime_le IS NULL AND e.zone_id IN (SELECT id FROM zones)))
        AND ($3::uuid IS NULL OR EXISTS (
              SELECT 1 FROM occupation o WHERE o.ferme_id = $1 AND o.serie_id = s.id AND o.supprime_le IS NULL AND o.emplacement_id = $3::uuid))
        AND ($4::date IS NULL OR s.prevu_fin_recolte >= $4::date)
        AND ($5::date IS NULL OR s.prevu_mise_en_place <= $5::date)
      ORDER BY s.prevu_mise_en_place, s.id
      LIMIT $6 OFFSET $7`,
    [fermeId, f.zoneId, f.emplacementId, f.du, f.au, LIMITE, decalage],
  );
  return rows.map(sansNuls);
}

// ── travaux_du_jour ─────────────────────────────────────────────────────────────────────────

interface SerieDuJour {
  readonly id: string;
  readonly espece: string | null;
  readonly mode: string | null;
  readonly parametres: unknown;
  readonly prevu_semis_pepiniere: string | null;
  readonly prevu_mise_en_place: string;
  readonly prevu_debut_recolte: string;
  readonly prevu_fin_recolte: string;
  readonly emplacement_ids: string[];
}

const MODES: readonly string[] = ['semis_direct', 'plant_maison', 'plant_achete'] satisfies readonly ModeItineraire[];

/**
 * Travaux prévus le `date` : semis en pépinière et mise en place des séries prévues ou en cours
 * (la mise en place d'un semis direct est un semis), puis les travaux prévus de l'instantané de
 * chaque série (T22), datés par le cœur (`datesTravailPrevu`), comme l'écran Aujourd'hui. Ce sont
 * les travaux PRÉVUS : un travail déjà fait reste dans la liste (le journal le dit).
 *
 * Toute la journée est calculée puis paginée : une journée ne compte que quelques centaines de
 * travaux au plus. La lecture SQL ne garde que les séries dont une date tombe ce jour-là ou dont
 * un travail prévu peut y tomber (décalage d'un an au plus autour des repères, PLAFONDS_TRAVAUX).
 */
export async function lireTravauxDuJour(c: Client, fermeId: string, date: string): Promise<Ligne[]> {
  const { rows } = await c.query<SerieDuJour>(
    `SELECT s.id::text AS id, es.nom AS espece, s.parametres->>'mode' AS mode,
            CASE WHEN jsonb_typeof(s.parametres->'travauxPrevus') = 'array' THEN s.parametres->'travauxPrevus' END AS parametres,
            s.prevu_semis_pepiniere::text AS prevu_semis_pepiniere, s.prevu_mise_en_place::text AS prevu_mise_en_place,
            s.prevu_debut_recolte::text AS prevu_debut_recolte, s.prevu_fin_recolte::text AS prevu_fin_recolte, ${EMPLACEMENTS_SERIE}
       FROM serie s ${NOMS_SERIE}
      WHERE s.ferme_id = $1 AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours')
        AND (s.prevu_semis_pepiniere = $2::date OR s.prevu_mise_en_place = $2::date
             OR (jsonb_typeof(s.parametres->'travauxPrevus') = 'array'
                 AND $2::date BETWEEN COALESCE(s.prevu_semis_pepiniere, s.prevu_mise_en_place) - 366 AND s.prevu_fin_recolte + 366))
      ORDER BY s.id`,
    [fermeId, date],
  );
  const semis: Ligne[] = [];
  const plantations: Ligne[] = [];
  const travaux: Ligne[] = [];
  for (const s of rows) {
    const commun = { serie_id: s.id, espece: s.espece, emplacement_ids: s.emplacement_ids };
    if (s.prevu_semis_pepiniere === date) semis.push(sansNuls({ type: 'semis', etape: 'semis_pepiniere', ...commun }));
    if (s.prevu_mise_en_place === date) {
      const type = s.mode === 'semis_direct' ? 'semis' : 'plantation';
      (type === 'semis' ? semis : plantations).push(sansNuls({ type, etape: 'mise_en_place', ...commun }));
    }
    if (s.parametres === null || s.mode === null || !MODES.includes(s.mode)) continue;
    const lus = validerTravauxPrevus(s.parametres, { mode: s.mode as ModeItineraire });
    if (!lus.ok) continue;
    const dates: DatesSerie = {
      ...(s.prevu_semis_pepiniere !== null && s.mode === 'plant_maison' ? { semisPepiniere: s.prevu_semis_pepiniere as DateCalendaire } : {}),
      miseEnPlace: s.prevu_mise_en_place as DateCalendaire,
      debutRecolte: s.prevu_debut_recolte as DateCalendaire,
      finRecolte: s.prevu_fin_recolte as DateCalendaire,
    };
    for (const t of lus.valeur) {
      if (!datesTravailPrevu(t, dates).includes(date as DateCalendaire)) continue;
      travaux.push(sansNuls({ type: 'travail', travail: t.type, categorie: t.categorie, outil: t.outil, ...commun }));
    }
  }
  return [...semis, ...plantations, ...travaux];
}

// ── recoltes ────────────────────────────────────────────────────────────────────────────────

/** Espèce d'un événement : celle de sa série, ou de la plantation de sa campagne. */
const ESPECE_EVENEMENT = `(SELECT es.nom FROM serie s JOIN espece es ON es.id = s.espece_id AND (es.ferme_id = $1 OR es.ferme_id IS NULL)
                            WHERE s.ferme_id = $1 AND s.id = e.serie_id
                           UNION ALL
                           SELECT es.nom FROM campagne ca JOIN plantation pl ON pl.id = ca.plantation_id AND pl.ferme_id = $1
                             JOIN espece es ON es.id = pl.espece_id AND (es.ferme_id = $1 OR es.ferme_id IS NULL)
                            WHERE ca.ferme_id = $1 AND ca.id = e.campagne_id
                           LIMIT 1) AS espece`;

/** Récoltes en vigueur (ni annulées, ni remplacées par une correction) du `du` au `au` compris. */
export async function lireRecoltes(c: Client, fermeId: string, du: string, au: string, decalage: number): Promise<Ligne[]> {
  const { rows } = await c.query<Ligne>(
    `SELECT e.id::text AS id, e.date::text AS date, e.serie_id::text AS serie_id, e.campagne_id::text AS campagne_id,
            ${ESPECE_EVENEMENT},
            CASE WHEN jsonb_typeof(e.detail->'quantite') = 'number' THEN (e.detail->>'quantite')::float8 END AS quantite,
            e.detail->>'unite' AS unite, e.detail->>'categorie' AS categorie, e.emplacement_ids::text[] AS emplacement_ids
       FROM evenements_en_vigueur e
      WHERE e.ferme_id = $1 AND e.type = 'recolte' AND e.date BETWEEN $2::date AND $3::date
      ORDER BY e.date, e.id
      LIMIT $4 OFFSET $5`,
    [fermeId, du, au, LIMITE, decalage],
  );
  return (await nommerSansCulture(c, fermeId, rows)).map(sansNuls);
}

/**
 * T161 : une récolte sans série ni campagne (pérenne sans campagne) : l'espèce de la pérenne de ses
 * planches, par la règle du cœur (la même qu'à la voix) ; sinon c'est dit, jamais deviné.
 */
async function nommerSansCulture(c: Client, fermeId: string, lignes: readonly Ligne[]): Promise<Ligne[]> {
  const aNommer = lignes.filter((l) => sansCulture({ serie_id: l.serie_id as string | null, campagne_id: l.campagne_id as string | null }));
  if (aNommer.length === 0) return [...lignes];
  const completees = await completerRecoltes(
    aNommer.map((l) => ({ id: l.id as string, date: l.date as string, emplacement_ids: JSON.stringify(l.emplacement_ids ?? []) })),
    lecteurPostgres(c, fermeId, ''),
  );
  const { rows } = await c.query<{ id: string; nom: string }>(`SELECT id::text AS id, nom FROM espece WHERE ferme_id = $1 OR ferme_id IS NULL`, [fermeId]);
  const noms = new Map(rows.map((e) => [e.id, e.nom]));
  const par = new Map(completees.map((l) => [l.id, noms.get(String(l.espece_id ?? ''))]));
  return lignes.map((l) => (par.has(l.id as string) ? { ...l, espece: par.get(l.id as string) ?? 'sans culture reconnue' } : l));
}

// ── traitements_en_cours ────────────────────────────────────────────────────────────────────

/**
 * Traitements en vigueur faits au plus tard le `date` et dont la récolte n'est autorisée qu'à
 * partir du `date` ou plus tard (le délai avant récolte court encore ce jour-là). La date
 * autorisée est comparée en texte ISO, après contrôle de sa forme : une donnée abîmée d'un
 * événement n'interrompt jamais la lecture.
 */
export async function lireTraitementsEnCours(c: Client, fermeId: string, date: string, decalage: number): Promise<Ligne[]> {
  const { rows } = await c.query<Ligne>(
    `SELECT e.id::text AS id, e.date::text AS date, p.nom_commercial AS produit, p.numero_amm,
            e.detail->>'recolteAutoriseeLe' AS recolte_autorisee_le,
            e.serie_id::text AS serie_id, e.campagne_id::text AS campagne_id, e.emplacement_ids::text[] AS emplacement_ids
       FROM evenements_en_vigueur e
       LEFT JOIN produit_phyto p ON p.id::text = lower(e.detail->>'produitPhytoId') AND (p.ferme_id = $1 OR p.ferme_id IS NULL)
      WHERE e.ferme_id = $1 AND e.type = 'traitement' AND e.date <= $2::date
        AND e.detail->>'recolteAutoriseeLe' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        AND e.detail->>'recolteAutoriseeLe' >= $2::text
      ORDER BY e.date, e.id
      LIMIT $3 OFFSET $4`,
    [fermeId, date, LIMITE, decalage],
  );
  return rows.map(sansNuls);
}

// ── vannes ──────────────────────────────────────────────────────────────────────────────────

/** Vannes (secteurs d'irrigation) non supprimées et leurs emplacements reliés le `date`. */
export async function lireVannes(c: Client, fermeId: string, date: string, decalage: number): Promise<Ligne[]> {
  const { rows } = await c.query<Ligne>(
    `SELECT s.id::text AS id, s.numero_vanne AS numero, s.nom, s.debit_litres_heure::float8 AS debit_litres_heure,
            COALESCE((
              SELECT array_agg(DISTINCT se.emplacement_id::text ORDER BY se.emplacement_id::text)
                FROM secteur_emplacement se JOIN emplacement em ON em.id = se.emplacement_id AND em.ferme_id = $1 AND em.supprime_le IS NULL
               WHERE se.ferme_id = $1 AND se.secteur_irrigation_id = s.id AND se.supprime_le IS NULL
                 AND se.du <= $2::date AND (se.au IS NULL OR se.au >= $2::date)), '{}') AS emplacement_ids
       FROM secteur_irrigation s
      WHERE s.ferme_id = $1 AND s.supprime_le IS NULL
      ORDER BY s.numero_vanne, s.id
      LIMIT $3 OFFSET $4`,
    [fermeId, date, LIMITE, decalage],
  );
  return rows.map(sansNuls);
}

// ── trouver_emplacement ─────────────────────────────────────────────────────────────────────

export type Resultat = 'unique' | 'ambigu' | 'aucun';

/** Lecture qui a donné les candidats : elle voyage dans le jeton `suite` (voir encoderSuite). */
export type Variante = 'entier' | 'zone' | 'planche';

export interface Candidats {
  readonly resultat: Resultat;
  readonly lignes: Ligne[];
  /** Décalage (en unités, voir candidats.ts) de la page suivante, ou null. */
  readonly prochain: number | null;
  readonly variante: Variante;
  /** Vrai quand la liste a été coupée à MAX_CANDIDATS : la réponse doit le dire. */
  readonly coupe: boolean;
}

/** Nom de zone comparable : `formeZone`, sans aucun espace (« E 1 » = « e1 »). */
const cleZone = (nom: string): string => formeZone(nom).replace(/ /g, '');

interface EmplacementForme extends EmplacementCandidat {
  /** `formeCode(code)`, calculée en JavaScript : la même règle que pour le texte cherché. */
  readonly forme: string;
}

/**
 * Emplacements non supprimés de la ferme (dans une zone non supprimée), avec la forme de leur
 * code. La comparaison se fait ici, en JavaScript, par `formeCode` des deux côtés (T107) : ni la
 * locale ni la version de Postgres n'y changent rien (œ, æ, ß, accents décomposés, espaces
 * insécables). Une ferme compte quelques milliers d'emplacements au plus : tout lire reste court.
 */
async function emplacementsDeLaFerme(c: Client, fermeId: string): Promise<EmplacementForme[]> {
  const { rows } = await c.query<EmplacementCandidat>(
    `SELECT e.id::text AS id, e.code, e.zone_id::text AS zone_id, z.nom AS zone, e.sorte
       FROM emplacement e JOIN zone z ON z.id = e.zone_id AND z.ferme_id = $1 AND z.supprime_le IS NULL
      WHERE e.ferme_id = $1 AND e.supprime_le IS NULL`,
    [fermeId],
  );
  return rows.map((r) => ({ ...r, forme: formeCode(r.code) }));
}

/** Emplacements dont la forme du code est l'une de `codes` (et, si donné, dans l'une des `zones`), triés. */
function parCodes(tous: readonly EmplacementForme[], codes: readonly string[], zones: ReadonlySet<string> | null): EmplacementCandidat[] {
  const voulus = new Set(codes);
  return trierEmplacements(tous.filter((e) => voulus.has(e.forme) && (zones === null || zones.has(e.zone_id)))).map(
    ({ id, code, zone_id, zone, sorte }) => ({ id, code, zone_id, zone, sorte }),
  );
}

/**
 * Candidats d'un texte, dans cet ordre :
 *   1. « entier » : le texte entier comme code d'emplacement (« E1 ») OU comme nom de zone
 *      (chez Théophane, « E1 » est une zone de 4 planches) ; une zone trouvée vient avec ses
 *      planches ; un code et un nom de zone identiques donnent les deux candidats ;
 *   2. « zone » : « <emplacement> du|de <zone> » (« planche 3 du tunnel 2 », « planche 2 de E1 »),
 *      la zone par son nom ; codes cherchés : « P3 », « 3 », et préfixés du nom de la zone
 *      (« E1-3 », « E1P3 ») ; zone inconnue : on passe à 3 ;
 *   3. « planche » : « planche N » ou le texte comme code, dans toutes les zones.
 * Comparaisons sans casse, sans accents, sans espaces (`formeCode`, `formeZone`). Jamais « le plus
 * proche » : plusieurs candidats, c'est « ambigu », avec tous les candidats. Plafonds de 2 000
 * candidats et de 200 lignes par page : candidats.ts. Une page demandée (décalage > 0) dont la
 * variante n'est plus celle que les données donnent rend 'perime' : jamais deux recherches mêlées.
 */
export async function trouverEmplacement(c: Client, fermeId: string, texte: string, position: { decalage: number; variante: string }): Promise<Candidats | 'perime'> {
  const lu = lireTexteEmplacement(texte);
  const { rows: zones } = await c.query<ZoneCandidate>(`SELECT id::text AS id, nom FROM zone WHERE ferme_id = $1 AND supprime_le IS NULL`, [fermeId]);
  const tous = await emplacementsDeLaFerme(c, fermeId);
  let variante: Variante;
  let liste: ListeCandidats;
  const cleEntiere = cleZone(texte);
  const zonesEntieres = cleEntiere === '' ? [] : zones.filter((z) => cleZone(z.nom) === cleEntiere);
  const codesEntiers = lu.codeEntier === '' ? [] : parCodes(tous, [lu.codeEntier], null);
  const voulues = lu.avecZone === null ? [] : zones.filter((z) => cleZone(z.nom) === cleZone(lu.avecZone?.zone ?? ''));
  if (zonesEntieres.length + codesEntiers.length > 0) {
    variante = 'entier';
    const ids = new Set(zonesEntieres.map((z) => z.id));
    liste = listeCandidats(zonesEntieres, tous.filter((e) => ids.has(e.zone_id)), codesEntiers);
  } else if (lu.avecZone !== null && voulues.length > 0) {
    variante = 'zone';
    const prefixes = [...new Set(voulues.map((z) => cleZone(z.nom)))];
    const codes = lu.avecZone.codes.flatMap((code) => [code, ...prefixes.flatMap((p) => [`${p}${code}`, `${p}-${code}`])]);
    liste = listeCandidats([], [], parCodes(tous, codes, new Set(voulues.map((z) => z.id))));
  } else {
    variante = 'planche';
    liste = listeCandidats([], [], parCodes(tous, lu.sansZone, null));
  }
  if (position.decalage > 0 && position.variante !== variante) return 'perime';
  const page = pageDeCandidats(liste.unites, position.decalage);
  return {
    resultat: liste.nombre === 0 ? 'aucun' : liste.nombre === 1 ? 'unique' : 'ambigu',
    lignes: page.lignes.map((l) => ({ ...l })),
    prochain: page.prochain,
    variante,
    coupe: liste.coupe,
  };
}
