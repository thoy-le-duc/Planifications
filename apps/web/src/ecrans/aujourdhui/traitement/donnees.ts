/**
 * Saisie d'un traitement (T52) : lectures (cultures en place, produits utilisables) et écritures
 * par la porte, en ajout seul. Une saisie = UNE transaction ; la ligne est vérifiée par les
 * règles du serveur (`validerSaisie`) avant d'être écrite. Le DAR du produit est figé dans le
 * détail (`detailTraitement` du cœur). L'annulation (bandeau du dialogue, registre de la ferme)
 * est un événement de plus, vérifié dans la transaction : la saisie visée est encore en vigueur.
 */
import {
  detailTraitement,
  enVigueurDesTraitements,
  finOccupationSqlite,
  resteAArracher,
  validerSaisie,
  type CultureConcernee,
  type DateCalendaire,
  type DetailTraitement,
  type Id,
  type ProduitPourTraitement,
  type Quantite,
  type SourceSaisie,
} from '@planif/core';
import type { PorteDonnees, SaisieEvenement } from '@planif/sync';
import { lireSaisies } from '@planif/sync/dates-reelles';
import { chaineDe } from '@planif/sync/fait-unique';
import { enTerre, mentionFinDepassee, type NotesEnTerre } from '../en-place.ts';
import { jourDuTelephone } from '../jour.ts';

/**
 * Annonce de la saisie à la journée suivie d'Aujourd'hui (annoncerSaisie de ../cache.ts) : le
 * changement qui suit ne relit que la culture touchée. Rend de quoi retirer l'annonce (échec).
 * Absente (registre de la ferme) : rien n'est annoncé.
 */
export type Annoncer = (culture: CultureConcernee) => () => void;

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** Écriture refusée avant l'envoi (règle du serveur), avec un message clair. */
export class TraitementRefuse extends Error {}

export interface EmplacementTraite {
  readonly id: string;
  readonly code: string;
  /** Longueur occupée par la culture (m), à défaut celle de l'emplacement. */
  readonly longueurM: number;
  readonly largeurM: number | null;
}

export interface CultureEnPlace {
  /** null (T143b) : une plantation pérenne sans campagne cette année ; ses planches disent ce qui est traité. */
  readonly cible: CultureConcernee | null;
  /** Série, campagne, ou plantation sans campagne. */
  readonly cibleId: string;
  readonly nom: string;
  /** Espèce de la série ou de la plantation : l'usage e-phy de la culture traitée en dépend (T76). */
  readonly espece: string;
  readonly especeId: string;
  readonly varieteId: string | null;
  /** Récolte prévue, si le plan la donne. */
  readonly recolte: { readonly du: string; readonly au: string } | null;
  /** T176 : « Fin prévue le 7 juin, arrachage pas noté », ou null. */
  readonly mention: string | null;
  readonly emplacements: readonly EmplacementTraite[];
}

export interface ProduitUtilisable extends ProduitPourTraitement {
  readonly bio: boolean;
  /** N° AMM de la fiche ('' si aucun) : le produit vient d'e-phy si le catalogue le connaît (T76). */
  readonly numeroAmm: string;
}

/**
 * T143d : les occupations du jour se lisent une fois. L'EXISTS d'avant les relisait toutes pour chaque série : 14 s sur
 * la grande ferme. Paramètres : ferme, ferme, jour, jour.
 */
export const SQL_SERIES = `SELECT s.id AS cible, e.nom AS espece, v.nom AS variete, s.espece_id, s.variete_id, s.prevu_debut_recolte AS recolte_du, s.prevu_fin_recolte AS recolte_au, s.prevu_mise_en_place AS mise_en_place FROM serie s
  JOIN espece e ON e.id = s.espece_id LEFT JOIN variete v ON v.id = s.variete_id
  WHERE s.ferme_id = ? AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours')
    AND s.id IN (SELECT o.serie_id FROM occupation o WHERE o.ferme_id = ? AND o.serie_id IS NOT NULL AND o.supprime_le IS NULL
      AND coalesce(o.reel_du, o.prevu_du) <= ? AND ${finOccupationSqlite('o')} >= ?)`;

/**
 * T176 : les séries dont la fin (T157, `finOccupationSqlite`) est passée sans arrachage rangé : encore en terre,
 * elles se traitent aussi. Paramètres : ferme, jour, ferme, jour.
 */
const SQL_SERIES_FINIES = `SELECT s.id AS cible, e.nom AS espece, v.nom AS variete, s.espece_id, s.variete_id, s.prevu_debut_recolte AS recolte_du, s.prevu_fin_recolte AS recolte_au, s.prevu_mise_en_place AS mise_en_place, f.fin FROM
  (SELECT o.serie_id, MAX(${finOccupationSqlite('o')}) AS fin FROM occupation o WHERE o.ferme_id = ? AND o.serie_id IS NOT NULL AND o.supprime_le IS NULL
    AND coalesce(o.reel_du, o.prevu_du) <= ? AND o.reel_au IS NULL GROUP BY o.serie_id) f
  JOIN serie s ON s.id = f.serie_id JOIN espece e ON e.id = s.espece_id LEFT JOIN variete v ON v.id = s.variete_id
  WHERE s.ferme_id = ? AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours') AND f.fin < ?`;

/** Paramètres : ferme, année, jour. */
const SQL_CAMPAGNES = `SELECT c.id AS cible, c.plantation_id AS plantation, e.nom AS espece, v.nom AS variete, p.espece_id, p.variete_id, c.debut_recolte_prevu AS recolte_du, c.fin_recolte_prevue AS recolte_au FROM campagne c
  JOIN plantation p ON p.id = c.plantation_id JOIN espece e ON e.id = p.espece_id LEFT JOIN variete v ON v.id = p.variete_id
  WHERE c.ferme_id = ? AND c.supprime_le IS NULL AND p.supprime_le IS NULL AND c.annee = ?
    AND (p.date_arrachage IS NULL OR p.date_arrachage > ?)`;

/**
 * T143b : asperges, kiwis, fraises en place depuis des années, sans campagne notée pour l'année (l'appli n'en
 * crée pas). Paramètres : ferme, jour, jour, année.
 */
const SQL_PLANTATIONS = `SELECT p.id AS cible, p.id AS plantation, e.nom AS espece, v.nom AS variete, p.espece_id, p.variete_id, NULL AS recolte_du, NULL AS recolte_au FROM plantation p
  JOIN espece e ON e.id = p.espece_id LEFT JOIN variete v ON v.id = p.variete_id
  WHERE p.ferme_id = ? AND p.supprime_le IS NULL AND p.date_plantation <= ? AND (p.date_arrachage IS NULL OR p.date_arrachage > ?)
    AND NOT EXISTS (SELECT 1 FROM campagne c WHERE c.plantation_id = p.id AND c.supprime_le IS NULL AND c.annee = ?)`;

/**
 * Les planches de ces séries et plantations (deux listes JSON), par l'index de la culture. `presente` : encore en
 * terre le jour. Une série l'est tant qu'aucun arrachage n'est rangé, sa fin prévue passée ou non (T176) ; une
 * plantation, jusqu'à la fin de son occupation. Paramètres : jour, jour, ferme, séries, jour, plantations.
 */
const SQL_EMPLACEMENTS = `SELECT o.serie_id, o.plantation_id, em.id, em.code, coalesce(o.longueur_m, em.longueur_m) AS longueur, em.longueur_m AS planche, em.largeur_m AS largeur, o.reel_du IS NOT NULL AS posee,
    CASE WHEN o.serie_id IS NOT NULL THEN o.reel_au IS NULL OR o.reel_au > ?1 ELSE coalesce(${finOccupationSqlite('o')}, '9999-12-31') > ?2 END AS presente
  FROM (SELECT * FROM occupation WHERE ferme_id = ?3 AND serie_id IN (SELECT value FROM json_each(?4))
    UNION ALL SELECT * FROM occupation WHERE ferme_id = ?3 AND serie_id IS NULL AND plantation_id IN (SELECT value FROM json_each(?6))) o
  JOIN emplacement em ON em.id = o.emplacement_id
  WHERE o.supprime_le IS NULL AND em.supprime_le IS NULL AND coalesce(o.reel_du, o.prevu_du) <= ?5
    AND em.actif_du <= ?5 AND (em.actif_au IS NULL OR em.actif_au > ?5)`;

/** Celles de ces séries (liste JSON, puis la ferme) dont un semis en pépinière est au journal, par l'index `serie`. */
const SQL_SEMEES_EN_PEPINIERE = `SELECT DISTINCT e.serie_id FROM evenement e WHERE e.serie_id IN (SELECT value FROM json_each(?)) AND e.ferme_id = ? AND e.type = 'realise'
  AND json_valid(e.detail) AND json_extract(e.detail, '$.etape') = 'semis_pepiniere'`;

const SQL_PRODUITS = `SELECT id, nom_commercial, numero_amm, delai_avant_recolte_jours, dose_maximale, utilisable_en_bio FROM produit_phyto
  WHERE (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL ORDER BY nom_commercial, id`;

interface LigneCulture {
  readonly cible: string;
  readonly espece: string;
  readonly variete: string | null;
  readonly espece_id: string;
  readonly variete_id: string | null;
  readonly recolte_du: string | null;
  readonly recolte_au: string | null;
}

interface LigneSerie extends LigneCulture {
  readonly mise_en_place: string | null;
  /** Seulement d'une série dont la fin est passée. */
  readonly fin?: string | null;
}

interface LigneEmplacement {
  readonly serie_id: string | null;
  readonly plantation_id: string | null;
  readonly id: string;
  readonly code: string;
  readonly longueur: number | null;
  readonly planche: number | null;
  readonly largeur: number | null;
  readonly posee: number;
  readonly presente: number;
}

/**
 * T176 : ce que le journal de ces séries dit au `jour` (saisies en vigueur) : les planches de leurs arrachages, y
 * compris ceux d'avant T157 que l'occupation ne porte pas ; et, des seules `aPoser` (semées en pépinière, aucune
 * mise en place rangée), de quoi dire si elles sont en terre (`enTerre`, la règle d'« Autre culture »). Lire tout
 * le journal de toutes les séries coûtait dix fois plus (grande ferme).
 */
async function notesDesSeries(porte: PorteDonnees, fermeId: string, series: readonly string[], aPoser: readonly string[], jour: string) {
  const lire = <T>(sql: string, parametres?: readonly unknown[]) => porte.lire<T>(sql, parametres);
  const [arrachages, autres] = await Promise.all([lireSaisies(lire, fermeId, series, 'arrachage'), lireSaisies(lire, fermeId, aPoser)]);
  const notes = new Map<string, { -readonly [E in keyof NotesEnTerre]: NotesEnTerre[E] } & { arrachees: (readonly string[])[] }>();
  const noter = (saisies: typeof arrachages, garder: (etape: string | null) => boolean) => {
    for (const s of enVigueurDesTraitements(saisies)) {
      const etape = s.type === 'recolte' ? 'recolte' : s.etape;
      if (s.date > jour || etape === null || !garder(etape)) continue;
      const date = s.date as DateCalendaire;
      let n = notes.get(s.serieId);
      if (n === undefined) notes.set(s.serieId, (n = { arrachees: [] }));
      if (etape === 'arrachage') n.arrachees.push(s.emplacementIds);
      else if (etape === 'recolte') n.debutRecolte = date;
      else if (etape === 'semis_pepiniere') n.semisPepiniere = date;
      else n.miseEnPlace = date;
    }
  };
  noter(arrachages, () => true);
  noter(autres, (etape) => etape !== 'arrachage');
  return notes;
}

const communDe = (l: LigneCulture) => ({
  cibleId: l.cible,
  nom: nomDe(l.espece, l.variete),
  espece: l.espece,
  especeId: l.espece_id,
  varieteId: l.variete_id,
  recolte: l.recolte_du === null ? null : { du: l.recolte_du, au: l.recolte_au ?? l.recolte_du },
});

const nomDe = (espece: string, variete: string | null) => (variete === null || variete === '' ? espece : `${espece} ${variete}`);

/**
 * Cultures en place le `jour` : séries prévues ou en cours en terre et pas arrachées (fin prévue passée comprise, T176,
 * les mêmes qu'« Autre culture »), campagnes de l'année, plantations pérennes sans campagne.
 */
export async function lireCulturesEnPlace(porte: PorteDonnees, fermeId: string, jour: string): Promise<CultureEnPlace[]> {
  const annee = Number(jour.slice(0, 4));
  const [enCours, finies, campagnes, plantations] = await Promise.all([
    porte.lire<LigneSerie>(SQL_SERIES, [fermeId, fermeId, jour, jour]),
    porte.lire<LigneSerie>(SQL_SERIES_FINIES, [fermeId, jour, fermeId, jour]),
    porte.lire<LigneCulture & { readonly plantation: string }>(SQL_CAMPAGNES, [fermeId, annee, jour]),
    porte.lire<LigneCulture & { readonly plantation: string }>(SQL_PLANTATIONS, [fermeId, jour, jour, annee]),
  ]);
  const vues = new Set(enCours.map((s) => s.cible));
  const series = [...enCours, ...finies.filter((s) => !vues.has(s.cible))];
  const idsSeries = series.map((s) => s.cible);
  const emplacements = await porte.lire<LigneEmplacement>(SQL_EMPLACEMENTS, [jour, jour, fermeId, JSON.stringify(idsSeries), jour, JSON.stringify([...campagnes, ...plantations].map((p) => p.plantation))]);
  const posees = new Set(emplacements.flatMap((e) => (e.serie_id !== null && e.posee === 1 ? [e.serie_id] : [])));
  // Sans semis en pépinière noté, la date prévue suffit : l'occupation commencée dit la série en place.
  const enGodets = new Set((await porte.lire<{ serie_id: string }>(SQL_SEMEES_EN_PEPINIERE, [JSON.stringify(idsSeries.filter((s) => !posees.has(s))), fermeId])).map((s) => s.serie_id));
  const aPoser = series.filter((s) => enGodets.has(s.cible));
  const notes = await notesDesSeries(porte, fermeId, idsSeries, aPoser.map((s) => s.cible), jour);
  const enPepiniere = new Set(aPoser.filter((s) => !enTerre(notes.get(s.cible), s.mise_en_place ?? jour, jour)).map((s) => s.cible));
  const parOccupant = new Map<string, (typeof emplacements)[number][]>();
  for (const e of emplacements) {
    const id = e.serie_id ?? e.plantation_id ?? '';
    const siens = parOccupant.get(id);
    if (siens === undefined) parOccupant.set(id, [e]);
    else siens.push(e);
  }
  const de = (cle: 'serie_id' | 'plantation_id', id: string, garder: ReadonlySet<string> | null = null): EmplacementTraite[] => {
    const vus = new Map<string, EmplacementTraite>();
    for (const e of parOccupant.get(id) ?? []) {
      if (e[cle] !== id || e.presente !== 1 || garder?.has(e.id) === false) continue;
      // T144 : deux morceaux d'une même planche s'additionnent, au centimètre ; sans dépasser la planche.
      const dejaPris = vus.get(e.id)?.longueurM ?? 0;
      const longueurM = Math.round((dejaPris + (e.longueur ?? 0)) * 100) / 100;
      vus.set(e.id, { id: e.id, code: e.code, longueurM: dejaPris === 0 || e.planche === null ? longueurM : Math.max(dejaPris, Math.min(longueurM, e.planche)), largeurM: e.largeur });
    }
    return [...vus.values()].sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }));
  };
  /** Aucune planche en terre alors qu'elle en avait : arrachée planche par planche. */
  const arrachee = (id: string, restantes: readonly EmplacementTraite[]) => restantes.length === 0 && (parOccupant.get(id)?.length ?? 0) > 0;
  const cultures: CultureEnPlace[] = [];
  for (const s of series) {
    if (enPepiniere.has(s.cible)) continue;
    const n = notes.get(s.cible);
    // Arrachage en partie : les planches qui restent ; sinon, noté, la série n'est plus en terre.
    let restent: ReadonlySet<string> | null = null;
    if (n !== undefined && n.arrachees.length > 0) {
      const planches = [...new Set((parOccupant.get(s.cible) ?? []).map((e) => e.id))];
      const reste = resteAArracher(planches, n.arrachees);
      if (reste.length === 0 || reste.length === planches.length) continue;
      restent = new Set(reste);
    }
    const siens = de('serie_id', s.cible, restent);
    if (arrachee(s.cible, siens)) continue;
    cultures.push({ cible: { sorte: 'serie', serieId: s.cible as Id<'Serie'> }, ...communDe(s), mention: s.fin == null ? null : mentionFinDepassee(s.fin, jour), emplacements: siens });
  }
  for (const c of campagnes) {
    const siens = de('plantation_id', c.plantation);
    if (!arrachee(c.plantation, siens)) cultures.push({ cible: { sorte: 'campagne', campagneId: c.cible as Id<'Campagne'> }, ...communDe(c), mention: null, emplacements: siens });
  }
  // Sans campagne ni planche, le traitement ne dirait pas ce qu'il vise.
  for (const p of plantations) {
    const siens = de('plantation_id', p.plantation);
    if (siens.length > 0) cultures.push({ cible: null, ...communDe(p), mention: null, emplacements: siens });
  }
  return cultures.sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.cibleId.localeCompare(b.cibleId));
}

function quantite(v: unknown): Quantite | null {
  if (typeof v !== 'string') return null;
  try {
    const q = JSON.parse(v) as { valeur?: unknown; unite?: unknown } | null;
    return q !== null && typeof q.valeur === 'number' && typeof q.unite === 'string' ? { valeur: q.valeur, unite: q.unite } : null;
  } catch {
    return null;
  }
}

/** Produits non archivés de la ferme et de la bibliothèque commune. */
export async function lireProduitsUtilisables(porte: PorteDonnees, fermeId: string): Promise<ProduitUtilisable[]> {
  const lignes = await porte.lire<{ id: string; nom_commercial: string; numero_amm: string | null; delai_avant_recolte_jours: number; dose_maximale: string | null; utilisable_en_bio: number }>(SQL_PRODUITS, [fermeId]);
  return lignes.map((l) => ({
    id: l.id,
    nomCommercial: l.nom_commercial,
    delaiAvantRecolteJours: l.delai_avant_recolte_jours,
    doseMaximale: quantite(l.dose_maximale),
    bio: l.utilisable_en_bio === 1,
    numeroAmm: (l.numero_amm ?? '').trim(),
  }));
}

export interface SaisieDuTraitement {
  readonly culture: CultureConcernee | null;
  readonly emplacementIds: readonly string[];
  /** Son `delaiAvantRecolteJours` est le DAR figé : celui du champ de la saisie (T76), pas forcément celui de la fiche. */
  readonly produit: ProduitPourTraitement;
  readonly date: string;
  readonly dose: Quantite;
  readonly surfaceTraiteeM2: number;
  readonly cible: string;
  readonly operateur: string;
}

export interface TraitementEcrit {
  readonly id: string;
  readonly recolteAutoriseeLe: string;
}

type Verification = NonNullable<Parameters<PorteDonnees['ecrireEnsemble']>[1]>;

/** Un lot prêt à écrire : ses événements (ids dans l'ordre), leurs ordres, et la vérification à lire DANS la transaction. */
export interface LotPrepare {
  readonly ids: readonly string[];
  readonly ordres: Parameters<PorteDonnees['ecrireEnsemble']>[0];
  readonly verification: Verification;
  readonly cultures: readonly CultureConcernee[];
}

/** Prépare les saisies, chacune vérifiée par les règles du serveur. `verifier` reçoit la ferme des lignes préparées. */
function preparer(porte: PorteDonnees, saisies: readonly SaisieEvenement[], verifier: (fermeId: string) => Verification): LotPrepare {
  if (saisies.length === 0) throw new TraitementRefuse('aucune culture à traiter');
  const preparees = saisies.map((saisie) => {
    const e = porte.preparerSaisie(saisie);
    const r = validerSaisie(e.ligne);
    if (!r.ok) throw new TraitementRefuse(r.erreur.message);
    return e;
  });
  return {
    ids: preparees.map((e) => e.id),
    ordres: preparees.map((e) => e.ordre),
    verification: verifier(preparees[0]?.ligne.ferme_id ?? ''),
    cultures: saisies.flatMap((s) => s.culture ?? []),
  };
}

/** Écrit un lot préparé en UNE transaction ; tout ou rien. */
async function ecrire(porte: PorteDonnees, lot: LotPrepare, annoncer: Annoncer | undefined): Promise<void> {
  const retraits = annoncer === undefined ? [] : lot.cultures.map((c) => annoncer(c));
  try {
    await porte.ecrireEnsemble(lot.ordres, lot.verification);
  } catch (erreur) {
    for (const retirer of retraits) retirer();
    throw erreur;
  }
}

function saisieDe(s: SaisieDuTraitement, source: SourceSaisie): { readonly saisie: SaisieEvenement; readonly recolteAutoriseeLe: string } {
  const detail = detailTraitement(s.produit, { dose: s.dose, surfaceTraiteeM2: s.surfaceTraiteeM2, cible: s.cible, operateur: s.operateur }, s.date as DateCalendaire);
  return {
    saisie: {
      type: 'traitement',
      date: s.date as DateCalendaire,
      source,
      culture: s.culture,
      emplacementIds: s.emplacementIds as Id<'Emplacement'>[],
      note: null,
      photos: [],
      remplaceEvenement: null,
      detail,
    },
    recolteAutoriseeLe: detail.recolteAutoriseeLe,
  };
}

/** Écrit le traitement, DAR du produit figé ; rend son id et sa date de récolte autorisée. */
export async function ecrireTraitement(porte: PorteDonnees, s: SaisieDuTraitement, annoncer?: Annoncer): Promise<TraitementEcrit> {
  const [ecrit] = await ecrireLotTraitement(porte, [s], annoncer);
  if (ecrit === undefined) throw new TraitementRefuse('traitement non écrit');
  return ecrit;
}

/**
 * Un même produit sur plusieurs cultures (T78) : UN événement `traitement` par saisie (une par
 * culture, avec ses emplacements et SON DAR figé), dans l'ordre, en UNE transaction. Tout ou rien :
 * une saisie refusée par les règles du serveur, une saisie datée après `aujourdhui` (T79 : le
 * registre note ce qui est fait), ou un lot vide → TraitementRefuse, rien d'écrit ni annoncé.
 */
export async function ecrireLotTraitement(porte: PorteDonnees, saisies: readonly SaisieDuTraitement[], annoncer?: Annoncer, aujourdhui: string = jourDuTelephone()): Promise<TraitementEcrit[]> {
  const { lot, ecrits } = preparerLotTraitement(porte, saisies, aujourdhui);
  await ecrire(porte, lot, annoncer);
  return ecrits;
}

/**
 * Le lot de `ecrireLotTraitement`, sans l'écrire : la dictée (T143b, `source` 'voix') l'écrit avec le reste de la
 * phrase, dans la même transaction. Mêmes refus, même relecture.
 */
export function preparerLotTraitement(porte: PorteDonnees, saisies: readonly SaisieDuTraitement[], aujourdhui: string, source: SourceSaisie = 'tap'): { readonly lot: LotPrepare; readonly ecrits: TraitementEcrit[] } {
  for (const s of saisies) {
    // Dates 'AAAA-MM-JJ' : l'ordre du texte est celui des jours ; une autre forme est refusée.
    if (!JOUR.test(s.date)) throw new TraitementRefuse('date du traitement illisible ; rien n’a été enregistré');
    if (s.date > aujourdhui) throw new TraitementRefuse('la date du traitement ne peut pas être après aujourd’hui ; rien n’a été enregistré');
  }
  const preparees = saisies.map((s) => saisieDe(s, source));
  const lot = preparer(
    porte,
    preparees.map((l) => l.saisie),
    (fermeId) => async (lire) => {
      // Relecture : un emplacement supprimé, ou actif ni à la date du traitement ni aujourd'hui (le formulaire
      // propose ceux d'aujourd'hui, un traitement se note après coup), refuse tout le lot.
      for (const s of saisies) {
        if (s.emplacementIds.length === 0) continue;
        const actifs = await lire<{ id: string }>(
          `SELECT id FROM emplacement WHERE id IN (${s.emplacementIds.map(() => '?').join(', ')}) AND ferme_id = ? AND supprime_le IS NULL
            AND ((actif_du <= ? AND (actif_au IS NULL OR actif_au > ?)) OR (actif_du <= ? AND (actif_au IS NULL OR actif_au > ?)))`,
          [...s.emplacementIds, fermeId, s.date, s.date, aujourdhui, aujourdhui],
        );
        const vus = new Set(actifs.map((a) => a.id.toLowerCase()));
        if (s.emplacementIds.some((e) => !vus.has(e.toLowerCase()))) {
          throw new TraitementRefuse('un emplacement traité a été supprimé ou n’est actif ni à la date du traitement ni aujourd’hui ; rien n’a été enregistré, rouvrez la saisie');
        }
      }
    },
  );
  return { lot, ecrits: preparees.map((l, i) => ({ id: lot.ids[i] ?? '', recolteAutoriseeLe: l.recolteAutoriseeLe })) };
}

/** La saisie visée n'est plus en vigueur (déjà annulée ou corrigée, ici ou ailleurs) : rien n'est écrit. */
export class TraitementPlusEnVigueur extends Error {}

const SQL_SAISIE = `SELECT type, date, serie_id, campagne_id, emplacement_ids, note, photos, detail FROM evenement
  WHERE id = ? AND ferme_id = ? AND json_valid(detail)`;

function textes(v: string | null): string[] {
  if (v === null) return [];
  try {
    const l: unknown = JSON.parse(v);
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface LigneSaisie {
  readonly type: SaisieEvenement['type'];
  readonly date: string;
  readonly serie_id: string | null;
  readonly campagne_id: string | null;
  readonly emplacement_ids: string | null;
  readonly note: string | null;
  readonly photos: string | null;
  readonly detail: string;
}

/** L'annulation de la saisie `id` de la ferme (un traitement ; à la dictée, T143d, toute saisie de terrain) : même détail, même culture, ses emplacements encore actifs le `jour`. */
async function annulationDe(porte: PorteDonnees, fermeId: string, id: string, jour: string, traitementSeul: boolean): Promise<SaisieEvenement> {
  const l = (await porte.lire<LigneSaisie>(SQL_SAISIE, [id, fermeId]))[0];
  if (l === undefined || (traitementSeul && l.type !== 'traitement')) throw new TraitementPlusEnVigueur('ce traitement n’est plus sur ce téléphone');
  const ids = textes(l.emplacement_ids);
  const actifs =
    ids.length === 0
      ? []
      : await porte.lire<{ id: string }>(
          `SELECT id FROM emplacement WHERE id IN (${ids.map(() => '?').join(', ')}) AND ferme_id = ? AND supprime_le IS NULL AND actif_du <= ? AND (actif_au IS NULL OR actif_au > ?)`,
          [...ids, fermeId, jour, jour],
        );
  const garder = new Set(actifs.map((a) => a.id.toLowerCase()));
  const culture: CultureConcernee | null =
    l.serie_id !== null ? { sorte: 'serie', serieId: l.serie_id as Id<'Serie'> } : l.campagne_id !== null ? { sorte: 'campagne', campagneId: l.campagne_id as Id<'Campagne'> } : null;
  return {
    type: l.type,
    date: l.date as DateCalendaire,
    source: 'tap',
    culture,
    emplacementIds: ids.filter((e) => garder.has(e.toLowerCase())) as Id<'Emplacement'>[],
    note: l.note,
    photos: textes(l.photos),
    remplaceEvenement: { sorte: 'annulation', evenementId: id as Id<'Evenement'> },
    detail: JSON.parse(l.detail) as DetailTraitement,
  } as SaisieEvenement;
}

/**
 * Annule le traitement `id` (en vigueur) : un événement d'annulation, même détail, même culture,
 * ses emplacements encore actifs le `jour`. Vérifié dans la transaction : `id` est toujours la
 * ligne en vigueur de sa chaîne (sinon TraitementPlusEnVigueur, rien d'écrit).
 */
export async function annulerTraitement(porte: PorteDonnees, fermeId: string, id: string, jour: string, annoncer?: Annoncer): Promise<string> {
  const [annulation] = await annulerLotTraitement(porte, fermeId, [id], jour, annoncer);
  if (annulation === undefined) throw new TraitementPlusEnVigueur('ce traitement n’a pas pu être annulé');
  return annulation;
}

/**
 * Annule tous les traitements `ids` d'un lot (T78) en UNE transaction : une annulation chacun, comme
 * `annulerTraitement`. Tout ou rien : un seul qui n'est plus en vigueur (déjà annulé ou corrigé) ou
 * qui n'est pas de la ferme `fermeId` → TraitementPlusEnVigueur, aucune annulation écrite. Rend les
 * ids des annulations, dans l'ordre de `ids`.
 */
export async function annulerLotTraitement(porte: PorteDonnees, fermeId: string, ids: readonly string[], jour: string, annoncer?: Annoncer): Promise<string[]> {
  const lot = await preparerAnnulationTraitements(porte, fermeId, ids, jour);
  await ecrire(porte, lot, annoncer);
  return [...lot.ids];
}

/** L'annulation de `annulerLotTraitement`, sans l'écrire (dictée, T143b) ; `traitementSeul` faux : toute saisie, même détail, même note (T143d). */
export async function preparerAnnulationTraitements(porte: PorteDonnees, fermeId: string, ids: readonly string[], jour: string, traitementSeul = true): Promise<LotPrepare> {
  if (new Set(ids.map((i) => i.toLowerCase())).size !== ids.length) throw new TraitementRefuse('le même traitement figure deux fois dans le lot');
  const annulations: SaisieEvenement[] = [];
  for (const id of ids) annulations.push(await annulationDe(porte, fermeId, id, jour, traitementSeul));
  return preparer(porte, annulations, () => async (lire) => {
    for (const id of ids) {
      const c = await chaineDe(lire, fermeId, id);
      if (c.annulee || c.enVigueur !== id) throw new TraitementPlusEnVigueur('ce traitement a déjà été annulé ou corrigé');
    }
  });
}
