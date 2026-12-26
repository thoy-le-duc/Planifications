/**
 * Saisie d'un traitement (T52) : lectures (cultures en place, produits utilisables) et écritures
 * par la porte, en ajout seul. Une saisie = UNE transaction ; la ligne est vérifiée par les
 * règles du serveur (`validerSaisie`) avant d'être écrite. Le DAR du produit est figé dans le
 * détail (`detailTraitement` du cœur). L'annulation (bandeau du dialogue, registre de la ferme)
 * est un événement de plus, vérifié dans la transaction : la saisie visée est encore en vigueur.
 */
import {
  detailTraitement,
  finOccupationSqlite,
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
import { chaineDe } from '@planif/sync/fait-unique';
import { dateDeFin, limiteFinie, lireJourneeDeSeries, seriesProposees } from '../calculs.ts';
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
  /** Plantation d'une pérenne : d'une année à l'autre, sa campagne change, pas elle (T185). */
  readonly plantationId: string | null;
  readonly nom: string;
  /** Espèce de la série ou de la plantation : l'usage e-phy de la culture traitée en dépend (T76). */
  readonly espece: string;
  readonly especeId: string;
  readonly varieteId: string | null;
  /** Famille botanique, pour le dessin d'une espèce qui n'en a pas (T172). */
  readonly famille: string | null;
  /** T176 : « Fin prévue le 7 juin » (arrachage pas noté), « Arrachée aujourd’hui » (« ce jour-là », T185), sinon null. */
  readonly mention: string | null;
  /** Récolte prévue, si le plan la donne. */
  readonly recolte: { readonly du: string; readonly au: string } | null;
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
const COLONNES_SERIE = `s.id AS cible, e.nom AS espece, f.nom AS famille, v.nom AS variete, s.espece_id, s.variete_id, s.prevu_debut_recolte AS recolte_du, s.prevu_fin_recolte AS recolte_au FROM serie s
  JOIN espece e ON e.id = s.espece_id LEFT JOIN famille f ON f.id = e.famille_id AND (f.ferme_id = e.ferme_id OR f.ferme_id IS NULL) LEFT JOIN variete v ON v.id = s.variete_id`;

export const SQL_SERIES = `SELECT ${COLONNES_SERIE}
  WHERE s.ferme_id = ? AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours')
    AND s.id IN (SELECT o.serie_id FROM occupation o WHERE o.ferme_id = ? AND o.serie_id IS NOT NULL AND o.supprime_le IS NULL
      AND coalesce(o.reel_du, o.prevu_du) <= ? AND ${finOccupationSqlite('o')} >= ?)`;

/** Paramètres : liste JSON des séries, ferme. */
const SQL_SERIES_PAR_ID = `SELECT ${COLONNES_SERIE}
  WHERE s.id IN (SELECT value FROM json_each(?)) AND +s.ferme_id = ? AND s.supprime_le IS NULL AND +s.statut IN ('prevue', 'en_cours')`;

/** T185 : pas encore plantée ce jour-là, elle n'y est pas. Paramètres : ferme, année, jour, jour. */
const SQL_CAMPAGNES = `SELECT c.id AS cible, c.plantation_id AS plantation, e.nom AS espece, f.nom AS famille, v.nom AS variete, p.espece_id, p.variete_id, c.debut_recolte_prevu AS recolte_du, c.fin_recolte_prevue AS recolte_au FROM campagne c
  JOIN plantation p ON p.id = c.plantation_id JOIN espece e ON e.id = p.espece_id LEFT JOIN famille f ON f.id = e.famille_id AND (f.ferme_id = e.ferme_id OR f.ferme_id IS NULL) LEFT JOIN variete v ON v.id = p.variete_id
  WHERE c.ferme_id = ? AND c.supprime_le IS NULL AND p.supprime_le IS NULL AND c.annee = ?
    AND p.date_plantation <= ? AND (p.date_arrachage IS NULL OR p.date_arrachage > ?)`;

/**
 * T143b : asperges, kiwis, fraises en place depuis des années, sans campagne notée pour l'année (l'appli n'en
 * crée pas). Paramètres : ferme, jour, jour, année.
 */
const SQL_PLANTATIONS = `SELECT p.id AS cible, p.id AS plantation, e.nom AS espece, f.nom AS famille, v.nom AS variete, p.espece_id, p.variete_id, NULL AS recolte_du, NULL AS recolte_au FROM plantation p
  JOIN espece e ON e.id = p.espece_id LEFT JOIN famille f ON f.id = e.famille_id AND (f.ferme_id = e.ferme_id OR f.ferme_id IS NULL) LEFT JOIN variete v ON v.id = p.variete_id
  WHERE p.ferme_id = ? AND p.supprime_le IS NULL AND p.date_plantation <= ? AND (p.date_arrachage IS NULL OR p.date_arrachage > ?)
    AND NOT EXISTS (SELECT 1 FROM campagne c WHERE c.plantation_id = p.id AND c.supprime_le IS NULL AND c.annee = ?)`;

/**
 * Une plantation n'a pas de fin prévue ; les occupations finies des pérennes sont lues aussi (arrachée planche par
 * planche, elle ne se traite plus). T176 : les planches d'une série à la fin passée sans arrachage rangé sont lues
 * du même coup (leur `fin` avant le jour) : une requête de plus lirait les occupations une seconde fois (0,3 s sur
 * la grande ferme). Celles finies depuis plus d'un an ne sont pas lues. Paramètres : ferme, jour, jour, limite, jour, jour.
 */
const SQL_EMPLACEMENTS = `SELECT o.serie_id, o.plantation_id, em.id, em.code, coalesce(o.longueur_m, em.longueur_m) AS longueur, em.longueur_m AS planche, em.largeur_m AS largeur, o.reel_au,
    coalesce(${finOccupationSqlite('o')}, '9999-12-31') AS fin
  FROM occupation o JOIN emplacement em ON em.id = o.emplacement_id
  WHERE o.ferme_id = ? AND o.supprime_le IS NULL AND em.supprime_le IS NULL
    AND coalesce(o.reel_du, o.prevu_du) <= ? AND (coalesce(${finOccupationSqlite('o')}, '9999-12-31') >= ? OR o.serie_id IS NULL
      OR (o.reel_au IS NULL AND ${finOccupationSqlite('o')} >= ?))
    AND em.actif_du <= ? AND (em.actif_au IS NULL OR em.actif_au > ?)`;

const SQL_ZONES = `SELECT em.id, z.nom FROM emplacement em JOIN zone z ON z.id = em.zone_id AND z.ferme_id = em.ferme_id WHERE em.ferme_id = ? AND em.supprime_le IS NULL`;

/** T185 : le nom de la zone de chaque planche. La recherche seule s'en sert : lu une fois la liste affichée, jamais avant. */
export async function lireZonesDesPlanches(porte: PorteDonnees, fermeId: string): Promise<ReadonlyMap<string, string>> {
  return new Map((await porte.lire<{ readonly id: string; readonly nom: string }>(SQL_ZONES, [fermeId])).map((l) => [l.id, l.nom]));
}

const SQL_PRODUITS = `SELECT id, nom_commercial, numero_amm, delai_avant_recolte_jours, dose_maximale, utilisable_en_bio FROM produit_phyto
  WHERE (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL ORDER BY nom_commercial, id`;

interface LigneEmplacement {
  readonly serie_id: string | null;
  readonly plantation_id: string | null;
  readonly id: string;
  readonly code: string;
  readonly longueur: number | null;
  readonly planche: number | null;
  readonly largeur: number | null;
  /** Arrachage noté, sinon null. */
  readonly reel_au: string | null;
  readonly fin: string;
}

interface LigneCulture {
  readonly cible: string;
  readonly espece: string;
  readonly famille: string | null;
  readonly variete: string | null;
  readonly espece_id: string;
  readonly variete_id: string | null;
  readonly recolte_du: string | null;
  readonly recolte_au: string | null;
}

const communDe = (l: LigneCulture) => ({
  cibleId: l.cible,
  nom: nomDe(l.espece, l.variete),
  espece: l.espece,
  especeId: l.espece_id,
  varieteId: l.variete_id,
  famille: l.famille,
  mention: null,
  recolte: l.recolte_du === null ? null : { du: l.recolte_du, au: l.recolte_au ?? l.recolte_du },
});

const nomDe = (espece: string, variete: string | null) => (variete === null || variete === '' ? espece : `${espece} ${variete}`);

/**
 * T185 : les séries dont aucune planche ne reste occupée le jour dit (toutes arrachées, ou plantées plus tard) : rien à
 * demander d'elles au journal. Une série sans occupation n'en est pas. `series` : lesquelles. Paramètres : ferme, jour, jour.
 */
const sqlPlusSurPlace = (series: string, ou = '') => `SELECT o.serie_id FROM occupation o WHERE o.ferme_id = ? AND ${series} AND o.supprime_le IS NULL
      GROUP BY o.serie_id HAVING max(coalesce(o.reel_du, o.prevu_du) <= ? AND coalesce(o.reel_au, '9999-12-31') > ?) = 0${ou}`;

/** Parmi une liste JSON (index ferme_culture, sans relire toutes les occupations). Paramètres : ferme, liste, jour, jour. */
const SQL_PLUS_SUR_PLACE = sqlPlusSurPlace('o.serie_id IN (SELECT value FROM json_each(?))');

/** T185 : les séries en cours ce jour-là d'après leurs seules dates. Celles déjà lues s'écartent avant d'ouvrir la ligne. Paramètres : ferme, liste JSON des lues, jour, limite. */
const SQL_SERIES_EN_COURS = `SELECT s.id FROM serie s WHERE s.ferme_id = ? AND s.id NOT IN (SELECT value FROM json_each(?)) AND s.supprime_le IS NULL
    AND s.statut IN ('prevue', 'en_cours') AND s.prevu_mise_en_place <= ? AND s.prevu_fin_recolte >= ?`;

/** Celles qu'une occupation couvre encore sont proposées. Paramètres : ferme, jour, limite, ferme, jour, jour, jour, jour. */
const SQL_FINIES_ANCIENNES = `SELECT s.id AS serie, s.espece_id, e.nom AS espece, s.variete_id FROM serie s JOIN espece e ON e.id = s.espece_id
  WHERE s.ferme_id = ? AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours')
    AND s.prevu_mise_en_place <= ? AND s.prevu_fin_recolte < ?
    AND s.id NOT IN (${sqlPlusSurPlace('o.serie_id IS NOT NULL', ` OR max(coalesce(o.reel_du, o.prevu_du) <= ? AND ${finOccupationSqlite('o')} >= ?) = 1`)})`;

export interface FinieAncienne {
  readonly serieId: string;
  readonly especeId: string;
  readonly espece: string;
  readonly varieteId: string | null;
}

/**
 * Les séries finies depuis plus d'un an sans arrachage noté, pas proposées : de quoi le dire. Seules celles que la
 * règle dit encore en terre (`seriesProposees`, la même qu'à la récolte) : ni restées en pépinière, ni notées arrachées.
 */
export async function lireFiniesAnciennes(porte: PorteDonnees, fermeId: string, jour: string): Promise<FinieAncienne[]> {
  const lignes = await porte.lire<{ serie: string; espece_id: string; espece: string; variete_id: string | null }>(SQL_FINIES_ANCIENNES, [fermeId, jour, limiteFinie(jour), fermeId, jour, jour, jour, jour]);
  if (lignes.length === 0) return [];
  const oubliees = new Set<string>(seriesProposees(await lireJourneeDeSeries(porte, fermeId, jour, lignes.map((l) => l.serie))).oubliees.map((e) => e.s.id));
  return lignes.filter((l) => oubliees.has(l.serie)).map((l) => ({ serieId: l.serie, especeId: l.espece_id, espece: l.espece, varieteId: l.variete_id }));
}

/** Ce que les cultures restées en terre ajoutent à la liste. */
interface Restees {
  readonly series: readonly LigneCulture[];
  readonly emplacements: readonly LigneEmplacement[];
  readonly mentions: ReadonlyMap<string, string>;
}

/**
 * T176 : parmi les planches à la fin passée depuis un an au plus, celles des séries encore en terre (règle de « Autre
 * culture », `seriesProposees`), avec leurs lignes et leur mention. T185 : les séries en cours dont aucune planche n'est
 * lue (sans occupation, ou planches désactivées) aussi. Rien n'est lu du journal s'il n'y en a aucune.
 */
async function lireResteesEnTerre(porte: PorteDonnees, fermeId: string, jour: string, finies: readonly LigneEmplacement[], dejaLa: ReadonlySet<string>): Promise<Restees> {
  const rien = { series: [], emplacements: [], mentions: new Map<string, string>() };
  const enCours = await porte.lire<{ readonly id: string }>(SQL_SERIES_EN_COURS, [fermeId, JSON.stringify([...dejaLa, ...finies.flatMap((e) => e.serie_id ?? [])]), jour, limiteFinie(jour)]);
  const sansPlanche = enCours.map((s) => s.id);
  const parties = sansPlanche.length === 0 ? [] : await porte.lire<{ readonly serie_id: string }>(SQL_PLUS_SUR_PLACE, [fermeId, JSON.stringify(sansPlanche), jour, jour]);
  const plusLa = new Set(parties.map((p) => p.serie_id));
  const candidates = [...finies.flatMap((e) => e.serie_id ?? []), ...sansPlanche.filter((s) => !plusLa.has(s))];
  if (candidates.length === 0) return rien;
  const enTerre = seriesProposees(await lireJourneeDeSeries(porte, fermeId, jour, candidates)).proposees;
  if (enTerre.length === 0) return rien;
  const series = await porte.lire<LigneCulture>(SQL_SERIES_PAR_ID, [JSON.stringify(enTerre.map((e) => e.s.id)), fermeId]);
  // Arrachée en partie : les seules planches qui restent.
  const restantes = new Set(enTerre.flatMap((e) => e.culture.emplacements.map((p) => `${e.s.id} ${p.id}`)));
  const emplacements = finies.filter((e) => restantes.has(`${e.serie_id ?? ''} ${e.id}`));
  const mentions = new Map<string, string>(enTerre.flatMap((e) => (e.finPassee === null ? [] : [[e.s.id, `Fin prévue le ${dateDeFin(e.finPassee, jour)}`] as const])));
  return { series, emplacements, mentions };
}

export interface CulturesEnDeuxTemps {
  /** Ce qui est dans ses dates, lu d'abord. */
  readonly courantes: CultureEnPlace[];
  /** La liste entière : les mêmes, puis celles encore en terre passé leur fin (T176). */
  readonly toutes: Promise<CultureEnPlace[]>;
}

/** `aujourdhui` : le jour du téléphone, pour dire « Arrachée aujourd’hui ». Cultures en place le `jour` : séries prévues ou en cours dont une occupation le couvre, ou encore en terre passé leur fin (T176), campagnes de l'année, plantations pérennes sans campagne. */
export async function lireCulturesEnPlace(porte: PorteDonnees, fermeId: string, jour: string, aujourdhui = jourDuTelephone()): Promise<CultureEnPlace[]> {
  return (await lireCulturesEnDeuxTemps(porte, fermeId, jour, aujourdhui)).toutes;
}

/**
 * T176 : savoir ce qui est encore en terre demande des lectures de plus (plusieurs secondes à la première ouverture sur
 * une grande ferme) : la saisie montre d'abord le reste, et ajoute ces cultures EN BAS, sans rien déplacer.
 */
export async function lireCulturesEnDeuxTemps(porte: PorteDonnees, fermeId: string, jour: string, aujourdhui: string): Promise<CulturesEnDeuxTemps> {
  const annee = Number(jour.slice(0, 4));
  const [couvrantes, campagnes, plantations, occupees] = await Promise.all([
    porte.lire<LigneCulture>(SQL_SERIES, [fermeId, fermeId, jour, jour]),
    porte.lire<LigneCulture & { readonly plantation: string }>(SQL_CAMPAGNES, [fermeId, annee, jour, jour]),
    porte.lire<LigneCulture & { readonly plantation: string }>(SQL_PLANTATIONS, [fermeId, jour, jour, annee]),
    porte.lire<LigneEmplacement>(SQL_EMPLACEMENTS, [fermeId, jour, jour, limiteFinie(jour), jour, jour]),
  ]);
  const couvrants = occupees.filter((e) => e.fin >= jour);
  const finies = occupees.filter((e) => e.serie_id !== null && e.fin < jour);
  /** La liste avec, ou sans, ce que `restees` ajoute. */
  const composer = (series: readonly LigneCulture[], restees: Restees): CultureEnPlace[] => {
  const parOccupant = new Map<string, LigneEmplacement[]>();
  for (const e of [...couvrants, ...restees.emplacements]) {
    const id = e.serie_id ?? e.plantation_id ?? '';
    const siens = parOccupant.get(id);
    if (siens === undefined) parOccupant.set(id, [e]);
    else siens.push(e);
  }
  const de = (cle: 'serie_id' | 'plantation_id', id: string): EmplacementTraite[] => {
    const vus = new Map<string, EmplacementTraite>();
    for (const e of parOccupant.get(id) ?? []) {
      if (e[cle] !== id) continue;
      // T144 : deux morceaux d'une même planche s'additionnent, au centimètre ; sans dépasser la planche.
      const dejaPris = vus.get(e.id)?.longueurM ?? 0;
      const longueurM = Math.round((dejaPris + (e.longueur ?? 0)) * 100) / 100;
      vus.set(e.id, { id: e.id, code: e.code, longueurM: dejaPris === 0 || e.planche === null ? longueurM : Math.max(dejaPris, Math.min(longueurM, e.planche)), largeurM: e.largeur });
    }
    return [...vus.values()].sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }));
  };
  const quand = jour === aujourdhui ? 'aujourd’hui' : 'ce jour-là';
  /** Arrachée le `jour` même : gardée (on a pu traiter le matin), et c'est dit, avec les planches si ce n'est pas tout. */
  const arracheeLeJour = (id: string, planches: readonly EmplacementTraite[]): string | null => {
    const debout = new Set((parOccupant.get(id) ?? []).filter((e) => e.serie_id === id && e.reel_au !== jour).map((e) => e.id));
    const faites = planches.filter((p) => !debout.has(p.id));
    if (faites.length === 0) return null;
    return faites.length === planches.length ? `Arrachée ${quand}` : `${faites.map((p) => p.code).join(' · ')} ${faites.length > 1 ? 'arrachées' : 'arrachée'} ${quand}`;
  };
  /** Pérenne qui avait des planches et n'en a plus : arrachée planche par planche, malgré sa campagne de l'année. */
  const finies = new Set(occupees.filter((e) => e.serie_id === null && e.fin < jour).map((e) => e.plantation_id));
  const debout = new Set(couvrants.map((e) => e.plantation_id));
  const cultures: CultureEnPlace[] = [
    ...series.map((s) => {
      const emplacements = de('serie_id', s.cible);
      const mentions = [arracheeLeJour(s.cible, emplacements), restees.mentions.get(s.cible) ?? null].filter((m) => m !== null);
      return { cible: { sorte: 'serie' as const, serieId: s.cible as Id<'Serie'> }, ...communDe(s), plantationId: null, mention: mentions.length === 0 ? null : mentions.join(' · '), emplacements };
    }),
    ...campagnes.filter((c) => debout.has(c.plantation) || !finies.has(c.plantation)).map((c) => ({
      cible: { sorte: 'campagne' as const, campagneId: c.cible as Id<'Campagne'> },
      ...communDe(c),
      plantationId: c.plantation,
      emplacements: de('plantation_id', c.plantation),
    })),
    // Sans campagne ni planche, le traitement ne dirait pas ce qu'il vise.
    ...plantations.map((p) => ({ cible: null, ...communDe(p), plantationId: p.plantation, emplacements: de('plantation_id', p.plantation) })).filter((p) => p.emplacements.length > 0),
  ];
  return cultures.sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.cibleId.localeCompare(b.cibleId));
  };
  const courantes = composer(couvrantes, { series: [], emplacements: [], mentions: new Map() });
  const dejaLa = new Set(couvrantes.map((s) => s.cible));
  const suite = async (): Promise<CultureEnPlace[]> => {
    const restees = await lireResteesEnTerre(porte, fermeId, jour, finies, dejaLa);
    if (restees.series.length === 0) return courantes;
    const completes = new Map(composer([...couvrantes, ...restees.series.filter((s) => !dejaLa.has(s.cible))], restees).map((c) => [c.cibleId, c]));
    // Chacune garde sa place ; les nouvelles viennent après, dans l'ordre des noms.
    const avant = courantes.map((c) => completes.get(c.cibleId) ?? c);
    const vues = new Set(courantes.map((c) => c.cibleId));
    return [...avant, ...[...completes.values()].filter((c) => !vues.has(c.cibleId))];
  };
  return { courantes, toutes: suite() };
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
