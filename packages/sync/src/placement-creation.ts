/**
 * T89 : zones, sous-zones et emplacements CRÉÉS par `porte.placer`, dans le même enregistrement que la serre qui les abrite
 * (placement.ts, chargé à la demande). Contrat : en-tête de placement-creation.test.ts.
 *
 * Rejoue avant d'écrire ce que le serveur refuserait (apps/api/src/sync/structure.ts, structure-lignes.ts) : lignes de la ferme
 * de la porte seulement (un identifiant déjà pris par une autre ferme est refusé, sa ligne n'est jamais touchée), zone parente et
 * zone d'un emplacement de la ferme et non supprimées, pas de boucle de zones, code d'emplacement unique dans sa zone (Q27, sans
 * casse ni espaces autour), placement validé par le cœur et refusé sans origine du plan, mêmes plafonds que le serveur. Une
 * suppression douce (l'annulation) est refusée tant que la ligne sert encore, comme au serveur. Le gérant est vérifié par
 * placement.ts, une fois par appel, avant tout changement.
 *
 * L'annulation rendue remet les valeurs d'avant ; annuler une création est une suppression douce, à l'instant de la porte.
 * T112b : une zone déjà enregistrée peut changer de zone parente (de la même ferme, active, sans boucle) et de place dans la serre de
 * sa parente (chapelles, tronçon), pour le regroupement en serre-module ; le reste de la zone ne change toujours pas ici.
 * T112c (contrat : en-tête de module-suites.test.ts) : une fois l'appel écrit, aucune zone fille hors de la grille de sa serre et aucune
 * zone sur la place d'une autre (exigerFinDAppel) ; une zone qu'un événement d'état d'abri de la ferme désigne ne se retire pas.
 */
import { identifiantNormalise, instantNormalise, validerEquipementsAbri, validerPlacement } from '@planif/core';
import { lireGrilleDetail, placeDansLaGrille, placeReduite, type GrilleSerre } from '@planif/core/placement';
import type { ChangementPlacement, TransactionLocale, ValeursEmplacementCreation, ValeursZoneCreation } from './types.ts';

/** Ce que la porte sait d'elle-même (comme ContextePlacement de placement.ts). */
export interface ContexteCreation {
  readonly fermeId: string;
  readonly maintenant: () => Date;
  /** T127 : l'origine du plan a été lue, et posée, plus haut dans le même appel ; placement.ts l'oublie quand elle change. */
  readonly memoire?: { origine: boolean };
}

type Ligne = Readonly<Record<string, unknown>>;

/** Mêmes listes et plafonds que la base et le serveur (@planif/db, PLAFONDS_STRUCTURE). */
const TYPES_ABRI: readonly string[] = ['plein_champ', 'tunnel', 'serre', 'hors_sol'];
/**
 * Une gouttière a des places et des pains (T51) : elle ne se crée pas ici. T97 : une gouttière existante se retire et se rétablit comme une
 * planche (sa sorte, ses places et ses pains ne changent jamais : `exigerInchangee`).
 */
const SORTES_CREEES: readonly string[] = ['planche', 'rang'];
const TEXTE_MAX = 200;
const LONGUEUR_MAX_M = 10_000;
const LARGEUR_MAX_M = 1_000;
const SURFACE_MAX_M2 = 10_000_000;

const COLONNES_ZONE = ['nom', 'zone_parente_id', 'type_abri', 'surface_m2', 'supprime_le', 'chapelle_debut', 'chapelle_fin', 'troncon', 'equipements_abri'] as const;
/** T112b : ce qui place une zone dans une serre-module ; sur une zone déjà enregistrée, ces colonnes peuvent changer (regroupement). */
const COLONNES_PLACE_ZONE = ['zone_parente_id', 'chapelle_debut', 'chapelle_fin', 'troncon'] as const;
/** Bornes de la base (CHECK zone_chapelle_debut, zone_chapelle_fin, zone_troncon). */
const CHAPELLES_MAX = 100;
const TRONCONS_MAX = 50;
const COLONNES_EMPLACEMENT = ['zone_id', 'code', 'sorte', 'longueur_m', 'largeur_m', 'placement', 'supprime_le'] as const;

function fautif(message: string): never {
  throw new Error(message);
}

const lire = <T>(tx: TransactionLocale, sql: string, parametres: readonly unknown[]): Promise<T[]> => tx.getAll<T>(sql, parametres);

/** Nom comparé comme la base (lower(btrim(code))). */
const enBase = (v: string): string => v.trim().toLowerCase();

/** Jour (AAAA-MM-JJ) de `instant` dans le fuseau de la ferme ; fuseau illisible : le jour UTC. */
function jourDansFuseau(instant: Date, fuseau: unknown): string {
  if (typeof fuseau === 'string' && fuseau !== '') {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
    } catch {
      // Fuseau inconnu du navigateur : le jour UTC.
    }
  }
  return instant.toISOString().slice(0, 10);
}

async function jourDeLaFerme(tx: TransactionLocale, ctx: ContexteCreation): Promise<string> {
  const [f] = await lire<{ fuseau_horaire: unknown }>(tx, 'SELECT fuseau_horaire FROM ferme WHERE id = ?', [ctx.fermeId]);
  return jourDansFuseau(ctx.maintenant(), f?.fuseau_horaire);
}

/** Décision du chef (T28s) : aucun placement tant que l'origine du plan de la ferme n'est pas posée ; lue une fois par appel (T127). */
export async function exigerOrigine(tx: TransactionLocale, ctx: ContexteCreation): Promise<void> {
  if (ctx.memoire?.origine === true) return;
  const [ferme] = await lire<{ o: unknown }>(tx, 'SELECT origine_plan AS o FROM ferme WHERE id = ?', [ctx.fermeId]);
  if (ferme === undefined || ferme.o === null) throw new Error('Posez d’abord le point de départ du plan de la ferme (son origine), avant d’y placer des éléments.');
  if (ctx.memoire !== undefined) ctx.memoire.origine = true;
}

function texte(v: unknown, quoi: string): string {
  const Quoi = `${quoi.charAt(0).toUpperCase()}${quoi.slice(1)}`;
  if (typeof v !== 'string' || v.trim() === '') return fautif(`Il manque ${quoi}.`);
  if (v.includes('\u0000')) return fautif(`${Quoi} contient un caractère interdit.`);
  if (v.length > TEXTE_MAX) return fautif(`${Quoi} est trop long (${String(TEXTE_MAX)} caractères au plus).`);
  return v;
}

function positif(v: unknown, max: number, message: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > max) return fautif(message);
  return v;
}

/** Colonnes reçues : connues, suppression en instant ISO UTC (jamais à la création). */
function recues(valeurs: Ligne, colonnes: readonly string[], existante: Ligne | undefined, quoi: string): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const [c, v] of Object.entries(valeurs)) {
    if (!colonnes.includes(c)) throw new Error(`Ce changement (${quoi}) contient une information inconnue.`);
    if (c === 'supprime_le' && v !== null && v !== undefined) {
      if (existante === undefined) throw new Error(`${quoi.charAt(0).toUpperCase()}${quoi.slice(1)} : une création ne se fait pas déjà supprimée.`);
      r[c] = instantNormalise(v) ?? fautif('Date de suppression illisible : un instant complet avec son fuseau est attendu.');
    } else if (v !== undefined) {
      r[c] = v;
    }
  }
  return r;
}

/**
 * Relecture T89 : sur une ligne déjà enregistrée, ces sortes ne servent qu'à l'annulation et au rétablissement (`supprime_le`),
 * et au placement d'une planche (`permises`). Toute autre colonne doit garder la valeur de la ligne : sinon rejet.
 */
function exigerInchangee(donnees: Readonly<Record<string, unknown>>, existante: Ligne | undefined, permises: readonly string[], quoi: string): void {
  if (existante === undefined) return;
  for (const [c, v] of Object.entries(donnees)) {
    if (permises.includes(c) || (v ?? null) === (existante[c] ?? null)) continue;
    const place = permises.includes('placement') ? ' et son placement' : permises.includes('zone_parente_id') ? ' et sa place dans une serre (zone parente, chapelles)' : '';
    throw new Error(`${quoi} déjà enregistrée ne se modifie pas ici : seuls sa suppression, son rétablissement${place} passent par ce changement.`);
  }
}

/** Une zone active de la ferme de la porte ; sinon rejet. */
async function exigerZoneActive(tx: TransactionLocale, ctx: ContexteCreation, id: string, message: string): Promise<void> {
  const [z] = await lire<{ n: number }>(tx, 'SELECT 1 AS n FROM zone WHERE id = ? AND ferme_id = ? AND supprime_le IS NULL', [id, ctx.fermeId]);
  if (z === undefined) throw new Error(message);
}

/** La parente n'est ni la zone ni l'une de ses sous-zones (pas de boucle), comme le serveur. */
async function exigerSansBoucle(tx: TransactionLocale, ctx: ContexteCreation, zoneId: string, parenteId: string): Promise<void> {
  const zones = await lire<{ id: string; zone_parente_id: string | null }>(tx, 'SELECT id, zone_parente_id FROM zone WHERE ferme_id = ?', [ctx.fermeId]);
  const parente = new Map(zones.map((z) => [z.id, z.zone_parente_id]));
  let courante: string | null = parenteId;
  for (let k = 0; courante !== null && k <= zones.length; k++) {
    if (courante === zoneId) throw new Error('Une zone ne se range pas dans elle-même ni dans l’une de ses sous-zones.');
    courante = parente.get(courante) ?? null;
  }
}

const entierDans = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;

/** Les colonnes d'un bâtiment qui font sa grille, et la serre que le cœur en lit (T127 : cases absentes ou raccourcies). */
const COLONNES_GRILLE = 'longueur_m, largeur_m, nb_chapelles, nb_troncons, largeur_allee_m, grille_detail';
const nombreOuNul = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const serreDe = (l: Ligne): GrilleSerre => ({
  longueurM: nombreOuNul(l.longueur_m) ?? 0,
  largeurM: nombreOuNul(l.largeur_m) ?? 0,
  nbChapelles: nombreOuNul(l.nb_chapelles),
  nbTroncons: nombreOuNul(l.nb_troncons),
  largeurAlleeM: nombreOuNul(l.largeur_allee_m),
  grilleDetail: lireGrilleDetail(l.grille_detail),
});
/** T127 : ces chapelles manquent-elles à la serre, sur ce tronçon ? (Une grille simple les a toutes.) */
const chapellesAbsentes = (serre: GrilleSerre, debut: unknown, fin: unknown, troncon: unknown): boolean =>
  serre.grilleDetail !== null && typeof debut === 'number' && typeof fin === 'number' && placeDansLaGrille(serre, debut, fin, typeof troncon === 'number' ? troncon : 1) === null;
const nomsDeChapelles = (debut: unknown, fin: unknown): string => (debut === fin ? `la chapelle ${String(debut)}` : `les chapelles ${String(debut)} à ${String(fin)}`);

/**
 * T112b : chapelles et tronçon d'une zone (`ligne`, telle qu'elle sera écrite). Forme : début et fin ensemble, entiers de 1 à 100,
 * début ≤ fin ; tronçon de 1 à 50. Si `dansLaGrille` : ils tiennent dans la grille du bâtiment non supprimé, de la ferme, qui abrite
 * la zone parente (tronçon 1 si la serre n'en donne pas) ; sans parente, ou parente sans serre à grille, aucune place. Comme le serveur.
 */
async function exigerPlaceDansLaSerre(tx: TransactionLocale, ctx: ContexteCreation, ligne: Ligne, dansLaGrille: boolean): Promise<void> {
  const debut = ligne.chapelle_debut ?? null;
  const fin = ligne.chapelle_fin ?? null;
  const troncon = ligne.troncon ?? null;
  if (debut === null && fin === null && troncon === null) return;
  if ((debut === null) !== (fin === null) || (debut !== null && (!entierDans(debut, CHAPELLES_MAX) || !entierDans(fin, CHAPELLES_MAX) || fin < debut))) {
    throw new Error(`Les chapelles d’une zone se donnent ensemble, de la première à la dernière, en nombres entiers de 1 à ${String(CHAPELLES_MAX)}.`);
  }
  if (troncon !== null && !entierDans(troncon, TRONCONS_MAX)) throw new Error(`Le tronçon d’une zone est un nombre entier de 1 à ${String(TRONCONS_MAX)}.`);
  if (!dansLaGrille) return;
  const parente = ligne.zone_parente_id ?? null;
  if (typeof parente !== 'string') throw new Error('Une zone posée sur des chapelles se range dans une serre : donnez-lui pour zone parente celle d’une serre à grille.');
  const [serre] = await lire<Ligne>(
    tx,
    `SELECT ${COLONNES_GRILLE} FROM batiment WHERE zone_id = ? AND ferme_id = ? AND supprime_le IS NULL`,
    [parente, ctx.fermeId],
  );
  const chapelles = serre?.nb_chapelles ?? null;
  if (typeof chapelles !== 'number') {
    throw new Error('La zone parente n’est pas abritée par une serre à grille (chapelles et tronçons) : une zone n’y a ni chapelles ni tronçon.');
  }
  const troncons = typeof serre?.nb_troncons === 'number' ? serre.nb_troncons : 1;
  if (typeof fin === 'number' && fin > chapelles) {
    throw new Error(`Les chapelles ${String(debut)} à ${String(fin)} sortent de la serre, qui en a ${String(chapelles)}.`);
  }
  if (troncon !== null && troncon > troncons) throw new Error(`Le tronçon ${String(troncon)} sort de la serre, qui en a ${String(troncons)}.`);
  if (serre !== undefined && chapellesAbsentes(serreDe(serre), debut, fin, troncon)) {
    throw new Error(`La serre n’a pas ${nomsDeChapelles(debut, fin)} sur le tronçon ${String(troncon ?? 1)} : sa forme y est découpée, choisissez d’autres chapelles.`);
  }
}

/**
 * T112c (constat 2b) : deux zones vivantes de la même parente, de la ferme, ne se chevauchent pas (mêmes chapelles sur le même
 * tronçon, nul = 1). Vérifié UNE fois l.appel écrit, comme le serveur en fin de lot (verifierStructureFinDeLot) : un regroupement
 * qui permute des zones passe par des états intermédiaires sans compter. `zones` : les zones posées, déplacées ou rétablies par
 * l'appel, dans l'ordre ; la dernière est examinée en premier. Une zone sans chapelles ne chevauche rien.
 */
async function exigerSansChevauchements(tx: TransactionLocale, ctx: ContexteCreation, zones: readonly string[]): Promise<void> {
  for (const id of [...new Set([...zones].reverse())]) {
    const [z] = await lire<Ligne>(tx, 'SELECT zone_parente_id, chapelle_debut, chapelle_fin, troncon FROM zone WHERE id = ? AND ferme_id = ? AND supprime_le IS NULL', [id, ctx.fermeId]);
    const parente = z?.zone_parente_id ?? null;
    const debut = z?.chapelle_debut ?? null;
    const fin = z?.chapelle_fin ?? null;
    if (typeof parente !== 'string' || typeof debut !== 'number' || typeof fin !== 'number') continue;
    const troncon = typeof z?.troncon === 'number' ? z.troncon : 1;
    const [autre] = await lire<{ nom: unknown; chapelle_debut: unknown; chapelle_fin: unknown }>(
      tx,
      `SELECT nom, chapelle_debut, chapelle_fin FROM zone
        WHERE ferme_id = ? AND zone_parente_id = ? AND supprime_le IS NULL AND id <> ? AND chapelle_debut IS NOT NULL AND chapelle_fin IS NOT NULL
          AND chapelle_debut <= ? AND chapelle_fin >= ? AND COALESCE(troncon, 1) = ?
        ORDER BY chapelle_debut, nom LIMIT 1`,
      [ctx.fermeId, parente, id, fin, debut, troncon],
    );
    if (autre === undefined) continue;
    throw new Error(
      `Cette zone chevauche « ${String(autre.nom)} », qui tient les chapelles ${String(autre.chapelle_debut)} à ${String(autre.chapelle_fin)} de ce tronçon : choisissez d’autres chapelles.`,
    );
  }
}

/** « « A » », « « A » et « B » », « « A », « B », « C » et 2 autres » : les noms des zones, trois au plus (comme le serveur). */
function nomsDeZones(noms: readonly string[]): string {
  const cites = noms.slice(0, 3).map((n) => `« ${n} »`);
  const reste = noms.length - cites.length;
  const parties = reste > 0 ? [...cites, `${String(reste)} ${reste > 1 ? 'autres' : 'autre'}`] : cites;
  return parties.length <= 1 ? parties.join('') : `${parties.slice(0, -1).join(', ')} et ${parties.at(-1) ?? ''}`;
}

/**
 * T112c (constat 1) : les zones filles vivantes de `zoneId` (de la ferme) qui ont une place tiennent dans la grille du bâtiment vivant
 * qui abrite `zoneId` une fois l'appel écrit ; sans bâtiment, ou sans grille, aucune fille ne garde de place. Une fille sans chapelles
 * ni tronçon ne retient rien. Comme le serveur (verifierFillesDansLaGrille).
 */
async function exigerFillesDansLaGrille(tx: TransactionLocale, ctx: ContexteCreation, zoneId: string): Promise<void> {
  const [serre] = await lire<Ligne>(
    tx,
    `SELECT ${COLONNES_GRILLE} FROM batiment WHERE zone_id = ? AND ferme_id = ? AND supprime_le IS NULL`,
    [zoneId, ctx.fermeId],
  );
  const filles = await lire<{ nom: unknown; chapelle_debut: unknown; chapelle_fin: unknown; troncon: unknown }>(
    tx,
    `SELECT nom, chapelle_debut, chapelle_fin, troncon FROM zone
      WHERE zone_parente_id = ? AND ferme_id = ? AND supprime_le IS NULL AND (chapelle_debut IS NOT NULL OR chapelle_fin IS NOT NULL OR troncon IS NOT NULL)
      ORDER BY chapelle_debut IS NULL, chapelle_debut, nom`,
    [zoneId, ctx.fermeId],
  );
  if (filles.length === 0) return;
  const chapelles = serre?.nb_chapelles;
  if (typeof chapelles !== 'number') {
    const noms = nomsDeZones(filles.map((f) => String(f.nom)));
    throw new Error(
      filles.length > 1
        ? `Les zones ${noms} sont posées sur des chapelles de cette serre : replacez-les ou sortez-les de la serre d’abord.`
        : `La zone ${noms} est posée sur des chapelles de cette serre : replacez-la ou sortez-la de la serre d’abord.`,
    );
  }
  const troncons = typeof serre?.nb_troncons === 'number' ? serre.nb_troncons : 1;
  for (const f of filles) {
    const nom = String(f.nom);
    if (typeof f.chapelle_debut === 'number' && typeof f.chapelle_fin === 'number' && f.chapelle_fin > chapelles) {
      throw new Error(
        `La serre n’aurait plus que ${String(chapelles)} ${chapelles > 1 ? 'chapelles' : 'chapelle'}, mais la zone « ${nom} » est sur les chapelles ${String(f.chapelle_debut)} à ${String(f.chapelle_fin)} : replacez-la d’abord.`,
      );
    }
    const troncon = typeof f.troncon === 'number' ? f.troncon : 1;
    if (troncon > troncons) {
      throw new Error(`La serre n’aurait plus que ${String(troncons)} ${troncons > 1 ? 'tronçons' : 'tronçon'}, mais la zone « ${nom} » est au tronçon ${String(troncon)} : replacez-la d’abord.`);
    }
    if (serre !== undefined && chapellesAbsentes(serreDe(serre), f.chapelle_debut, f.chapelle_fin, troncon)) {
      throw new Error(`La serre n’aurait plus ${nomsDeChapelles(f.chapelle_debut, f.chapelle_fin)} au tronçon ${String(troncon)}, où se trouve la zone « ${nom} » : replacez-la d’abord.`);
    }
  }
}

/**
 * T127 : une serre dont le détail de la grille change ne raccourcit pas une case où une zone est posée (`avant` et `apres` : la ligne du
 * bâtiment). Vu au moment de l'écriture : la zone se replace d'abord. Comme le serveur (verifierPlacesGardees).
 */
export async function exigerPlacesGardees(tx: TransactionLocale, ctx: ContexteCreation, avant: Ligne, apres: Ligne): Promise<void> {
  if ((avant.supprime_le ?? null) !== null || typeof apres.zone_id !== 'string' || avant.zone_id !== apres.zone_id || (apres.grille_detail ?? null) === (avant.grille_detail ?? null)) return;
  const filles = await lire<Ligne>(
    tx,
    `SELECT nom, chapelle_debut, chapelle_fin, troncon FROM zone
      WHERE zone_parente_id = ? AND ferme_id = ? AND supprime_le IS NULL AND chapelle_debut IS NOT NULL AND chapelle_fin IS NOT NULL ORDER BY chapelle_debut, nom`,
    [apres.zone_id, ctx.fermeId],
  );
  for (const f of filles) {
    const troncon = nombreOuNul(f.troncon) ?? 1;
    if (placeReduite(serreDe(avant), serreDe(apres), nombreOuNul(f.chapelle_debut) ?? 1, nombreOuNul(f.chapelle_fin) ?? 0, troncon)) {
      throw new Error(`La zone « ${String(f.nom)} » occupe ${nomsDeChapelles(f.chapelle_debut, f.chapelle_fin)} du tronçon ${String(troncon)}, que cette forme raccourcirait : replacez-la d’abord.`);
    }
  }
}

/**
 * T112c (constat 1) : zones dont les filles sont à revoir après l'écriture d'un bâtiment (`existant` avant, `ligne` après) : celle
 * qu'il abritait, vivant, et n'abrite plus (supprimé, détaché, abrité ailleurs) ; celle qu'il abrite après, si sa grille change pour
 * elle. Placement.ts les vérifie une fois l'appel écrit (exigerFinDAppel), comme le serveur en fin de lot.
 */
export function modulesTouches(ligne: Ligne, existant: Ligne | undefined): string[] {
  const zoneDe = (x: Ligne | undefined): string | null => (x !== undefined && (x.supprime_le ?? null) === null && typeof x.zone_id === 'string' ? x.zone_id : null);
  const ancienne = zoneDe(existant);
  const nouvelle = zoneDe(ligne);
  const grilleChange =
    ancienne !== nouvelle || (ligne.nb_chapelles ?? null) !== (existant?.nb_chapelles ?? null) || (ligne.nb_troncons ?? null) !== (existant?.nb_troncons ?? null) ||
    (ligne.grille_detail ?? null) !== (existant?.grille_detail ?? null);
  return [...(ancienne !== null && ancienne !== nouvelle ? [ancienne] : []), ...(nouvelle !== null && grilleChange ? [nouvelle] : [])];
}

/** T112c : ce qu'un appel de `placer` vérifie une fois tout écrit, dans l'ordre des changements (le dernier noté est vu en premier). */
export interface FinDAppel {
  /** Zones posées, déplacées ou rétablies dans une serre (constat 2b). */
  readonly zones: string[];
  /** Zones dont un bâtiment a changé la grille ou qu'il a cessé d'abriter (constat 1). */
  readonly modules: string[];
}

/**
 * T112c : la grille des modules touchés (constat 1), puis le chevauchement des zones placées (constat 2b), une fois l'appel écrit.
 * Rejet au premier défaut : la transaction locale est annulée, rien n'est écrit.
 */
export async function exigerFinDAppel(tx: TransactionLocale, ctx: ContexteCreation, fin: FinDAppel): Promise<void> {
  const derniersDabord = (ids: readonly string[]): string[] => [...new Set([...ids].reverse())];
  for (const zoneId of derniersDabord(fin.modules)) await exigerFillesDansLaGrille(tx, ctx, zoneId);
  await exigerSansChevauchements(tx, ctx, fin.zones);
}

/** Assolements non supprimés d'une saison pas terminée (fin ≥ jour de la ferme) dont `colonne` vaut `id`. */
async function assolementsEnCours(tx: TransactionLocale, ctx: ContexteCreation, colonne: 'zone_id' | 'emplacement_id', id: string): Promise<number> {
  const jour = await jourDeLaFerme(tx, ctx);
  const l = await lire(
    tx,
    `SELECT 1 AS n FROM assolement a JOIN saison s ON s.id = a.saison_id AND s.ferme_id = a.ferme_id
      WHERE a.ferme_id = ? AND a.${colonne} = ? AND a.supprime_le IS NULL AND s.fin >= ?`,
    [ctx.fermeId, id, jour],
  );
  return l.length;
}

/** Retirer une zone : ni bâtiment qui l'abrite, ni emplacement, ni sous-zone, ni assolement d'une saison en cours (règle du serveur). */
async function exigerZoneLibre(tx: TransactionLocale, ctx: ContexteCreation, id: string): Promise<void> {
  const abritee = await lire(tx, 'SELECT 1 AS n FROM batiment WHERE zone_id = ? AND ferme_id = ? AND supprime_le IS NULL', [id, ctx.fermeId]);
  if (abritee.length > 0) throw new Error('Cette zone est abritée par un bâtiment : retirez d’abord le bâtiment.');
  const pleine = await lire(
    tx,
    `SELECT 1 AS n WHERE EXISTS (SELECT 1 FROM emplacement WHERE zone_id = ? AND ferme_id = ? AND supprime_le IS NULL)
        OR EXISTS (SELECT 1 FROM zone WHERE zone_parente_id = ? AND ferme_id = ? AND supprime_le IS NULL)`,
    [id, ctx.fermeId, id, ctx.fermeId],
  );
  if (pleine.length > 0) throw new Error('Cette zone contient encore des emplacements ou des sous-zones : retirez-les d’abord.');
  if ((await assolementsEnCours(tx, ctx, 'zone_id', id)) > 0) throw new Error('Cette zone est encore prévue dans le plan d’une saison en cours ou à venir.');
  // T112c (constat 3) : un événement d'état d'abri de la ferme qui désigne la zone (annulations comprises) est un historique ; un détail
  // illisible ne désigne rien (CASE : json_extract n'est jamais appelé sur un texte qui n'est pas du JSON).
  const historique = await lire(
    tx,
    `SELECT 1 AS n FROM evenement WHERE ferme_id = ? AND type = 'etat_abri'
        AND lower(CASE WHEN json_valid(detail) THEN json_extract(detail, '$.zoneId') END) = lower(?) LIMIT 1`,
    [ctx.fermeId, id],
  );
  if (historique.length > 0) {
    throw new Error('Cette zone a un historique d’état d’abri (ouvrants, portes, chauffage, voile) au journal : elle ne se retire pas, pour garder cet historique.');
  }
}

/** Retirer un emplacement : aucune occupation d'une série active ou d'une plantation en place, aucun assolement en cours. */
async function exigerEmplacementLibre(tx: TransactionLocale, ctx: ContexteCreation, id: string): Promise<void> {
  const jour = await jourDeLaFerme(tx, ctx);
  const occupe = await lire(
    tx,
    `SELECT 1 AS n FROM occupation o
       LEFT JOIN serie s ON s.id = o.serie_id AND s.ferme_id = o.ferme_id
       LEFT JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id
      WHERE o.emplacement_id = ? AND o.ferme_id = ? AND o.supprime_le IS NULL
        AND ((s.id IS NOT NULL AND s.supprime_le IS NULL AND s.statut IN ('prevue', 'en_cours'))
          OR (p.id IS NOT NULL AND p.supprime_le IS NULL AND (p.date_arrachage IS NULL OR p.date_arrachage > ?)))`,
    [id, ctx.fermeId, jour],
  );
  if (occupe.length > 0) throw new Error('Cet emplacement est occupé par une culture prévue, en cours ou en place : libérez-le avant de le retirer.');
  if ((await assolementsEnCours(tx, ctx, 'emplacement_id', id)) > 0) throw new Error('Cet emplacement est encore prévu dans le plan d’une saison en cours ou à venir.');
}

/**
 * Crée (ou, pour une annulation, modifie) une zone de la ferme de la porte ; rend son annulation. `placees` reçoit la zone si elle est
 * posée, déplacée ou rétablie (T112c : chevauchement vérifié en fin d'appel).
 */
export async function placerZoneCreation(
  tx: TransactionLocale,
  ctx: ContexteCreation,
  id: string,
  valeurs: ValeursZoneCreation,
  placees: string[],
): Promise<ChangementPlacement> {
  const [existante] = await lire<Ligne>(tx, `SELECT ferme_id, ${COLONNES_ZONE.join(', ')} FROM zone WHERE id = ?`, [id]);
  if (existante !== undefined && existante.ferme_id !== ctx.fermeId) throw new Error('Zone introuvable dans cette ferme.');
  const donnees = recues(valeurs as Ligne, COLONNES_ZONE, existante, 'zone');
  if (donnees.zone_parente_id !== undefined && donnees.zone_parente_id !== null) {
    donnees.zone_parente_id = identifiantNormalise(donnees.zone_parente_id) ?? fautif('Zone parente introuvable dans cette ferme.');
  }
  if (donnees.equipements_abri !== undefined && donnees.equipements_abri !== null) {
    const e = validerEquipementsAbri(donnees.equipements_abri);
    if (!e.ok) throw new Error(`Équipements de la zone : ${e.message}.`);
    donnees.equipements_abri = JSON.stringify(e.valeur);
  }
  exigerInchangee(donnees, existante, ['supprime_le', ...COLONNES_PLACE_ZONE], 'Une zone');
  const ligne: Ligne = {
    zone_parente_id: null,
    type_abri: 'plein_champ',
    surface_m2: null,
    supprime_le: null,
    chapelle_debut: null,
    chapelle_fin: null,
    troncon: null,
    ...existante,
    ...donnees,
  };
  const nom = texte(ligne.nom, 'le nom de la zone');
  const typeAbri = ligne.type_abri ?? 'plein_champ';
  if (typeof typeAbri !== 'string' || !TYPES_ABRI.includes(typeAbri)) throw new Error('Type d’abri inconnu.');
  const surface = ligne.surface_m2 === null ? null : positif(ligne.surface_m2, SURFACE_MAX_M2, 'La surface de la zone doit être un nombre de m² plus grand que 0.');
  const parente = ligne.zone_parente_id;
  if (parente !== null && typeof parente !== 'string') throw new Error('Zone parente introuvable dans cette ferme.');
  const active = ligne.supprime_le === null;
  const retablie = existante !== undefined && existante.supprime_le !== null && active;
  if (active && parente !== null && (existante === undefined || retablie || existante.zone_parente_id !== parente)) {
    if (parente === id) throw new Error('Une zone ne se range pas dans elle-même ni dans l’une de ses sous-zones.');
    await exigerZoneActive(tx, ctx, parente, 'Zone parente introuvable dans cette ferme, ou supprimée.');
    await exigerSansBoucle(tx, ctx, id, parente);
  }
  // T112b : la place dans la serre de la parente, revue à la création, au rétablissement, ou quand la parente ou la place change.
  const placeChange = existante === undefined || retablie || COLONNES_PLACE_ZONE.some((c) => (ligne[c] ?? null) !== (existante[c] ?? null));
  await exigerPlaceDansLaSerre(tx, ctx, ligne, active && placeChange);
  // T112c : le chevauchement se vérifie une fois l'appel écrit (exigerSansChevauchements, placement.ts).
  if (active && placeChange) placees.push(id);
  if (!active && existante?.supprime_le === null) await exigerZoneLibre(tx, ctx, id);

  const instant = ctx.maintenant().toISOString();
  if (existante === undefined) {
    await tx.execute(
      `INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, equipements_abri, chapelle_debut, chapelle_fin, troncon, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL)`,
      [id, ctx.fermeId, nom, parente, typeAbri, surface, ligne.equipements_abri ?? null, ligne.chapelle_debut ?? null, ligne.chapelle_fin ?? null, ligne.troncon ?? null, instant, instant],
    );
    return { sorte: 'zone_creation', id, valeurs: { supprime_le: instant } };
  }
  const rangee: Ligne = {
    nom,
    zone_parente_id: parente,
    type_abri: typeAbri,
    surface_m2: surface,
    supprime_le: ligne.supprime_le,
    chapelle_debut: ligne.chapelle_debut ?? null,
    chapelle_fin: ligne.chapelle_fin ?? null,
    troncon: ligne.troncon ?? null,
    equipements_abri: ligne.equipements_abri ?? null,
  };
  const modifiees = COLONNES_ZONE.filter((c) => Object.hasOwn(donnees, c));
  if (modifiees.length > 0) {
    await tx.execute(`UPDATE zone SET ${modifiees.map((c) => `${c} = ?`).join(', ')}, modifie_le = ? WHERE id = ? AND ferme_id = ?`, [
      ...modifiees.map((c) => rangee[c] ?? null),
      instant,
      id,
      ctx.fermeId,
    ]);
  }
  return { sorte: 'zone_creation', id, valeurs: Object.fromEntries(modifiees.map((c) => [c, existante[c] ?? null])) };
}

type PlacementRecu = { readonly x: number; readonly y: number; readonly orientation_deg: number } | null;

/** Crée (ou, pour une annulation, modifie) un emplacement de la ferme de la porte ; rend son annulation. */
export async function placerEmplacementCreation(
  tx: TransactionLocale,
  ctx: ContexteCreation,
  id: string,
  valeurs: ValeursEmplacementCreation,
): Promise<ChangementPlacement> {
  const [existante] = await lire<Ligne>(
    tx,
    `SELECT ferme_id, zone_id, code, sorte, longueur_m, largeur_m, placement_x_m, placement_y_m, orientation_deg, actif_au, supprime_le FROM emplacement WHERE id = ?`,
    [id],
  );
  if (existante !== undefined && existante.ferme_id !== ctx.fermeId) throw new Error('Emplacement introuvable dans cette ferme.');
  const donnees = recues(valeurs as Ligne, COLONNES_EMPLACEMENT, existante, 'emplacement');
  if (donnees.zone_id !== undefined) donnees.zone_id = identifiantNormalise(donnees.zone_id) ?? fautif('Zone introuvable dans cette ferme.');
  exigerInchangee(donnees, existante, ['supprime_le', 'placement'], 'Une planche');
  const placementAvant: PlacementRecu =
    typeof existante?.placement_x_m === 'number' && typeof existante.placement_y_m === 'number' && typeof existante.orientation_deg === 'number'
      ? { x: existante.placement_x_m, y: existante.placement_y_m, orientation_deg: existante.orientation_deg }
      : null;
  const ligne: Ligne = { sorte: 'planche', largeur_m: null, placement: null, supprime_le: null, ...existante, ...(existante === undefined ? {} : { placement: placementAvant }), ...donnees };
  const zone = typeof ligne.zone_id === 'string' ? ligne.zone_id : fautif('Il manque la zone de l’emplacement.');
  const code = texte(ligne.code, 'le code de l’emplacement');
  const sorte = ligne.sorte;
  // Une création est une planche ou un rang ; une ligne déjà enregistrée garde sa sorte (gouttière comprise), qu'on ne change pas ici.
  if (typeof sorte !== 'string' || (existante === undefined && !SORTES_CREEES.includes(sorte))) throw new Error('Sorte d’emplacement inconnue : une planche ou un rang.');
  const longueur = positif(ligne.longueur_m, LONGUEUR_MAX_M, `La longueur de l’emplacement doit être un nombre de mètres de plus de 0 à ${String(LONGUEUR_MAX_M)}.`);
  const largeur = ligne.largeur_m === null ? null : positif(ligne.largeur_m, LARGEUR_MAX_M, `La largeur de l’emplacement doit être un nombre de mètres de plus de 0 à ${String(LARGEUR_MAX_M)}.`);
  const p: unknown = ligne.placement ?? null;
  if (p !== null && typeof p !== 'object') throw new Error('Placement de l’emplacement illisible.');
  const lu = (p ?? {}) as { readonly x?: unknown; readonly y?: unknown; readonly orientation_deg?: unknown };
  const r = validerPlacement({ table: 'emplacement', ligne: { placement_x_m: lu.x ?? null, placement_y_m: lu.y ?? null, orientation_deg: lu.orientation_deg ?? null } });
  if (!r.ok) throw new Error(r.erreur.message);
  const active = ligne.supprime_le === null;
  const retabli = existante !== undefined && existante.supprime_le !== null && active;
  if (active) {
    if (r.valeur.placement_x_m !== null) await exigerOrigine(tx, ctx);
    if (existante === undefined || retabli || existante.zone_id !== zone) await exigerZoneActive(tx, ctx, zone, 'Zone de l’emplacement introuvable dans cette ferme, ou supprimée.');
    const enService = existante === undefined || existante.actif_au === null;
    if (enService && (existante === undefined || retabli || existante.zone_id !== zone || existante.code !== code)) {
      const codes = await lire<{ code: unknown }>(
        tx,
        'SELECT code FROM emplacement WHERE ferme_id = ? AND zone_id = ? AND supprime_le IS NULL AND actif_au IS NULL AND id <> ?',
        [ctx.fermeId, zone, id],
      );
      if (codes.some((c) => typeof c.code === 'string' && enBase(c.code) === enBase(code))) throw new Error(`Le code « ${code.trim()} » existe déjà dans cette zone.`);
    }
  }
  if (!active && existante?.supprime_le === null) await exigerEmplacementLibre(tx, ctx, id);

  const instant = ctx.maintenant().toISOString();
  if (existante === undefined) {
    await tx.execute(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, nombre_pains, actif_du, actif_au, remplace,
         placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, '[]', ?, ?, ?, ?, ?, NULL)`,
      [id, ctx.fermeId, zone, code, sorte, longueur, largeur, await jourDeLaFerme(tx, ctx), r.valeur.placement_x_m, r.valeur.placement_y_m, r.valeur.orientation_deg, instant, instant],
    );
    return { sorte: 'emplacement_creation', id, valeurs: { supprime_le: instant } };
  }
  const rangee: Ligne = {
    zone_id: zone,
    code,
    sorte,
    longueur_m: longueur,
    largeur_m: largeur,
    placement_x_m: r.valeur.placement_x_m,
    placement_y_m: r.valeur.placement_y_m,
    orientation_deg: r.valeur.orientation_deg,
    supprime_le: ligne.supprime_le,
  };
  const modifiees = COLONNES_EMPLACEMENT.filter((c) => Object.hasOwn(donnees, c));
  const colonnes = modifiees.flatMap((c) => (c === 'placement' ? ['placement_x_m', 'placement_y_m', 'orientation_deg'] : [c]));
  if (colonnes.length > 0) {
    await tx.execute(`UPDATE emplacement SET ${colonnes.map((c) => `${c} = ?`).join(', ')}, modifie_le = ? WHERE id = ? AND ferme_id = ?`, [
      ...colonnes.map((c) => rangee[c] ?? null),
      instant,
      id,
      ctx.fermeId,
    ]);
  }
  const avant: Record<string, unknown> = Object.fromEntries(modifiees.map((c) => [c, c === 'placement' ? placementAvant : (existante[c] ?? null)]));
  return { sorte: 'emplacement_creation', id, valeurs: avant };
}
