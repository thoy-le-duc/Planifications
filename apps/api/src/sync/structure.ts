/**
 * Parcellaire et catalogue de la ferme écrits par le téléphone (T10s : import hors ligne de T14b,
 * écrans de structure) : zone, emplacement, saison, assolement (toujours d'une ferme) ; famille,
 * espèce, variété pour les lignes de la ferme seulement. Contrat : en-tête de
 * structure.integration.test.ts. Même modèle que les séries (serie.ts) et les itinéraires
 * (itineraire.ts).
 *
 * Les règles d'une ligne (structure-lignes.ts) sont rejouées sur la ligne COMPLÈTE (pour un
 * PATCH : ligne existante + colonnes reçues). Ce fichier ajoute ce qui demande la base : le renvoi
 * identique, l'appartenance des références (à la ferme seule, ou à la ferme ou à la bibliothèque
 * commune), ce qui sert encore une ligne qu'on supprime, et l'historique (`modification`, écrit
 * par le serveur seul).
 *
 * Droits : ceux des séries (serie.ts) : tout membre actif de la ferme, gérant ou équipier
 * (`fermesDeLUtilisateur`, relu en base à chaque lot). Un membre retiré ou un invité qui n'a pas
 * encore accepté n'écrit rien ('ferme_interdite').
 *
 * T28s (Q31) : le placement réel est réservé au GÉRANT de la ferme de la ligne (rôle relu dans la
 * transaction du lot) : créer, modifier ou supprimer un bâtiment ; poser, redessiner ou effacer le
 * contour d'une zone ; placer, déplacer ou ranger un emplacement. Un renvoi identique est accepté
 * avant ce contrôle (rien n'est écrit) ; supprimer une zone ou un emplacement placés, ou les
 * modifier sans toucher au placement, reste ouvert à tout membre actif. Les règles du cœur
 * (validerPlacement, validerContour) sont rejouées sur la ligne complète (structure-lignes.ts) ;
 * ici s'ajoute ce que la base seule sait : zone d'un bâtiment de la ferme, non supprimée, sans
 * contour et sans autre bâtiment ; contour refusé sur une zone abritée ; une zone abritée ne se
 * supprime pas tant que son bâtiment n'est pas supprimé ou détaché. L'origine du plan :
 * structure-origine.ts.
 *
 * T112c (contrat : en-tête de module-suites.integration.test.ts) : un bâtiment ne laisse jamais une zone fille hors de sa grille
 * (réduire la grille, supprimer, détacher ou ré-abriter le bâtiment est refusé tant qu'une fille vivante y a une place) ; rétablir une
 * zone qui a des chapelles ou un tronçon est un placement (gérant) ; deux zones vivantes d'une même parente ne se chevauchent pas ;
 * une zone dont un événement d'état d'abri de la ferme désigne l'identifiant ne se retire pas (le journal garde son historique).
 *
 * T32c (Q35) : le profil de croissance d'une espèce (`profil_croissance`) se règle par le GÉRANT
 * seulement (droitsDuProfil) : le profil après l'écriture est comparé à celui relu en base, sous
 * le verrou de la ligne, dans la transaction du lot ; un renvoi de la même valeur reste ouvert à
 * tout membre actif, comme les autres colonnes de l'espèce.
 *
 * Bibliothèque commune (ferme_id nul) : en lecture seule. Un PUT à ferme_id nul est refusé par
 * les règles de la ligne ; une telle ligne se comporte, pour un PATCH, exactement comme une ligne
 * inexistante (la requête du verrou ne voit que les fermes de l'utilisateur), et un PUT sur son id
 * est refusé (même id, autres valeurs). Une ligne d'une autre ferme : de même (T10d). Une ligne ne
 * change jamais de ferme.
 *
 * Un PUT qui reprend l'id d'une ligne d'une autre ferme (ou de la bibliothèque) est refusé « cette
 * saisie existe déjà avec d'autres valeurs », comme pour les séries (serie.ts) : la réponse dit
 * seulement qu'un tel identifiant existe (UUID v7 tiré au hasard, rien de sa ferme ni de ses valeurs).
 *
 * Plafonds (structure-lignes.ts) : les règles sont rejouées sur la ligne complète, si bien qu'une
 * ligne existante qui en dépasse un (écrite avant eux, ou directement en base) ne peut plus être
 * modifiée depuis le téléphone tant qu'on ne ramène pas la valeur sous le plafond dans le même envoi.
 *
 * Une plantation retient sa place et son espèce tant qu'elle est en place : sans date d'arrachage,
 * ou arrachage prévu après la date du jour (fuseau de la ferme).
 *
 * T10t (contrat : en-tête de structure-suites.integration.test.ts) : refus, pas de cascade. Les
 * assolements actifs d'une saison non terminée (fin ≥ date du jour dans le fuseau de la ferme)
 * retiennent leur zone, leur emplacement et leur espèce, et figent la famille de l'espèce ; une
 * saison est retenue par tout son plan ; une espèce aussi par ses variétés et itinéraires actifs.
 * Le message compte ce qui bloque. Code d'emplacement unique par zone (Q27), comme l'index
 * emplacement_zone_code_actif_idx (migration 0029).
 *
 * Le serveur ne croit jamais le téléphone : chaque identifiant reçu est relu en base (requêtes
 * paramétrées ; tables et colonnes sont des constantes de ce fichier), la ferme est filtrée dans
 * la requête même du verrou (FOR SHARE, FOR UPDATE), et tout se fait dans la transaction du lot
 * (upload.ts), sous le verrou consultatif de chaque ferme touchée : une ligne écrite plus haut
 * dans le même lot se référence (import), et ce qui occupe un emplacement ne change pas pendant
 * qu'on vérifie qu'il est libre (séries et occupations s'écrivent sous le même verrou).
 */
import { validerPlacement, validerProfilCroissance, type Id } from '@planif/core';
import { lireGrilleDetail, placeDansLaGrille, placeReduite, type GrilleSerre } from '@planif/core/placement';
import { modification } from '@planif/db';
import { sql, type SQL } from 'drizzle-orm';
import { estUuid } from '../auth/jetons.ts';
import type { Contexte } from '../dependances.ts';
import {
  ID_GLISSE,
  PRECISION_CHANGE_DE_FERME,
  PRECISION_CREEE_SUPPRIMEE,
  PRECISION_EXISTE_DEJA,
  PRECISION_INTROUVABLE,
  PRECISION_SANS_ORIGINE,
  PRECISION_SEUL_LE_GERANT,
  PRECISION_SEUL_LE_GERANT_PROFIL,
  PRECISION_ZONE_A_UN_CONTOUR,
  PRECISION_ZONE_ABRITEE_SUPPRIMEE,
  PRECISION_ZONE_DEJA_ABRITEE,
  PRECISION_CHAPELLES_SANS_PARENTE,
  PRECISION_PARENTE_SANS_GRILLE,
  PRECISION_HISTORIQUE_ETAT_ABRI,
  precisionChapellesHorsSerre,
  precisionChevauchement,
  precisionFilleHorsChapelles,
  precisionFilleHorsTroncons,
  precisionChapellesAbsentes,
  precisionFilleCaseAbsente,
  precisionFilleReduite,
  precisionFillesSansSerre,
  precisionTronconHorsSerre,
  refusDuCoeur,
  refusDuPlacement,
  refusDuProfil,
} from './messages.ts';
import type { Refus } from './motifs.ts';
import { noterEmplacement, type SuiviHorsSol } from './hors-sol.ts';
import { verifierRangementVide } from './plan-chemins.ts';
import { visibleParLaFerme, type TransactionDb } from './references.ts';
import {
  COLONNES_PLACEMENT_EMPLACEMENT,
  COLONNES_PLACEMENT_VANNE,
  COLONNES_STRUCTURE,
  validerStructure,
  type Ligne,
  type ResultatStructure,
  type TableEcrite,
} from './structure-lignes.ts';

export { estTableStructure, TABLES_STRUCTURE } from './structure-lignes.ts';

const NOM_ENTITE: Readonly<
  Record<TableEcrite, 'Zone' | 'Emplacement' | 'Famille' | 'Espece' | 'Variete' | 'Saison' | 'Assolement' | 'Batiment' | 'SecteurIrrigation' | 'SecteurEmplacement'>
> = {
  zone: 'Zone',
  emplacement: 'Emplacement',
  famille: 'Famille',
  espece: 'Espece',
  variete: 'Variete',
  saison: 'Saison',
  assolement: 'Assolement',
  batiment: 'Batiment',
  secteur_irrigation: 'SecteurIrrigation',
  secteur_emplacement: 'SecteurEmplacement',
};

/** Statuts d'une série qui occupe encore sa place et sa culture (décision du chef). */
const STATUTS_ACTIFS = sql`('prevue', 'en_cours')`;
/** Profondeur au plus de l'arbre des zones parcouru pour refuser une boucle (garde-fou). */
const PROFONDEUR_MAX_ZONES = 100;

/** Écriture reçue sur une table de structure : id de l'écriture PowerSync et colonnes (sans confiance). */
export interface EcritureStructureRecue {
  readonly op: 'PUT' | 'PATCH';
  readonly table: TableEcrite;
  readonly id: string;
  readonly donnees: Readonly<Record<string, unknown>>;
}

const invalide = (precision: string, fermeId: string | null): Refus => ({ motif: 'ecriture_invalide', precision, fermeId });

/** Refus d'une ligne que les règles de la ligne n'acceptent pas : règle du placement (T28s), du profil de croissance (T32a) ou du cœur. */
function refusDeLigne(v: Extract<ResultatStructure, { ok: false }>, fermeId: string | null): Refus {
  if (v.placement !== undefined) return refusDuPlacement(v.placement, fermeId);
  if (v.croissance !== undefined) return refusDuProfil(v.croissance, fermeId);
  return refusDuCoeur(v.erreur, fermeId);
}

/** Colonnes jsonb écrites par le téléphone en texte JSON : la valeur existante y est remise sous cette forme. */
const COLONNES_TEXTE_JSON: ReadonlySet<string> = new Set(['contour', 'profil_croissance', 'equipements_abri', 'grille_detail']);

/** Deux valeurs de placement (nombres, contours) égales, quelle que soit leur provenance (reçue, ou to_jsonb de Postgres). */
/** T112b : place d'une zone dans la serre de sa parente (serre-module). */
const COLONNES_PLACE_ZONE = ['chapelle_debut', 'chapelle_fin', 'troncon'] as const;

const memeValeur = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** La ligne `l` (validée) est-elle un placement en vigueur (bâtiment, contour, emplacement placé, non supprimés) ? */
function estPlacee(table: TableEcrite, l: Ligne): boolean {
  if (l.supprime_le != null) return false;
  switch (table) {
    case 'batiment':
      return true;
    case 'zone':
      return l.contour !== null;
    case 'emplacement':
    case 'secteur_irrigation':
      return l.placement_x_m !== null;
    default:
      return false;
  }
}

/**
 * La ligne `l` (validée) touche-t-elle au placement réel par rapport à `avant` (null : création) ?
 * Q31 : réservé au gérant. Un bâtiment est toujours placé : le créer, le modifier ou le supprimer
 * touche au placement. Une zone : son contour ou (T112b) ses chapelles changent, ou sa parente quand elle a des chapelles. Un emplacement : sa position ou son
 * orientation change, ou (relecture B2) sa zone change alors qu'il est placé avant ou après : il
 * suit sa zone, donc il se déplace. Relecture B1 : rétablir une ligne placée (elle redevient un
 * placement en vigueur) y touche aussi. Supprimer une zone ou un emplacement placés, ou les
 * modifier sans toucher à leur placement, reste ouvert à tout membre (T10s).
 */
function touchePlacement(table: TableEcrite, l: Ligne, avant: Ligne | null): boolean {
  if (estPlacee(table, l) && (avant === null || !estPlacee(table, avant))) return true;
  switch (table) {
    case 'batiment':
      return true;
    case 'zone': {
      // T112b : poser une zone sur des chapelles d'une serre-module est un placement ; changer la parente d'une zone qui a des
      // chapelles (avant ou après) aussi : c'est la déplacer d'un module à l'autre, ou l'en sortir.
      const aDesChapelles = (x: Ligne | null): boolean => x !== null && COLONNES_PLACE_ZONE.some((c) => x[c] != null);
      // T112c (constat 2a) : rétablir une zone qui a des chapelles ou un tronçon, même sans contour, la repose dans sa serre (B1).
      if (avant?.supprime_le != null && l.supprime_le == null && aDesChapelles(l)) return true;
      if (!memeValeur(l.contour, avant?.contour) || COLONNES_PLACE_ZONE.some((c) => !memeValeur(l[c], avant?.[c]))) return true;
      return (aDesChapelles(l) || aDesChapelles(avant)) && !memeValeur(l.zone_parente_id, avant?.zone_parente_id);
    }
    case 'emplacement': {
      if (COLONNES_PLACEMENT_EMPLACEMENT.some((c) => !memeValeur(l[c], avant?.[c]))) return true;
      const place = l.placement_x_m != null || avant?.placement_x_m != null;
      return place && !memeValeur(l.zone_id, avant?.zone_id);
    }
    case 'secteur_irrigation':
      // T57 : poser, déplacer ou retirer une vanne du plan.
      return COLONNES_PLACEMENT_VANNE.some((c) => !memeValeur(l[c], avant?.[c]));
    default:
      return false;
  }
}

/**
 * Droits et origine du placement : refus (Q31) si `l` touche au placement et que l'auteur n'est
 * pas gérant de sa ferme ; puis (décision du chef, T28s) aucun placement tant que l'origine du plan
 * de la ferme est nulle (relue dans la transaction : une origine posée plus haut dans le lot compte).
 * Supprimer, effacer ou ranger reste permis sans origine.
 */
async function droitsDuPlacement(
  tx: TransactionDb,
  table: TableEcrite,
  l: Ligne,
  avant: Ligne | null,
  fermeId: string,
  gerees: ReadonlySet<string>,
): Promise<Refus | null> {
  if (!touchePlacement(table, l, avant)) return null;
  if (!gerees.has(fermeId)) return invalide(PRECISION_SEUL_LE_GERANT, fermeId);
  if (!estPlacee(table, l)) return null;
  const sansOrigine = await existe(tx, sql`SELECT 1 FROM ferme f WHERE f.id = ${fermeId}::uuid AND f.origine_plan IS NULL`);
  return sansOrigine ? invalide(PRECISION_SANS_ORIGINE, fermeId) : null;
}

/**
 * Forme canonique d'un profil de croissance (T32c) : le profil relu par le cœur, en texte JSON
 * (clés dans l'ordre du cœur), ou 'null'. Un profil illisible (écrit directement en base hors des
 * règles) n'a pas de forme canonique : undefined, toujours « différent ».
 */
function profilCanonique(v: unknown): string | undefined {
  const r = validerProfilCroissance(v ?? null);
  return r.ok ? JSON.stringify(r.valeur) : undefined;
}

/**
 * T32c (Q35) : seul le gérant de la ferme de la ligne règle le profil de croissance d'une espèce.
 * « Régler » = toute écriture dont le profil APRÈS diffère de celui d'AVANT (relu en base, sous
 * FOR UPDATE, dans la transaction du lot), comparés comme profils relus par le cœur, pas comme
 * textes : PATCH qui change le profil ou le remet à nul ; PUT (création, `avant` null) dont le
 * profil n'est pas nul. Renvoyer la valeur en base n'est pas régler. `gerees` : rôle relu dans la
 * même transaction (upload.ts). Les autres colonnes de l'espèce gardent leurs droits ordinaires.
 */
function droitsDuProfil(table: TableEcrite, l: Ligne, avant: Ligne | null, fermeId: string, gerees: ReadonlySet<string>): Refus | null {
  if (table !== 'espece') return null;
  const apres = profilCanonique(l.profil_croissance);
  const precedent = profilCanonique(avant === null ? null : avant.profil_croissance);
  if (apres !== undefined && apres === precedent) return null;
  return gerees.has(fermeId) ? null : invalide(PRECISION_SEUL_LE_GERANT_PROFIL, fermeId);
}

/** Colonnes de `table`, préfixées par `alias`, séparées par des virgules. */
function colonnes(table: TableEcrite, alias: string): SQL {
  return sql.join(
    COLONNES_STRUCTURE[table].map((c) => sql`${sql.identifier(alias)}.${sql.identifier(c)}`),
    sql`, `,
  );
}

/** `jsonb_populate_record` de `ligne` sur le type ligne de `table`, sous l'alias r. */
function enregistrement(table: TableEcrite, ligne: Ligne): SQL {
  return sql`jsonb_populate_record(NULL::${sql.identifier(table)}, ${JSON.stringify(ligne)}::jsonb) r`;
}

/**
 * La ligne `id` existe-t-elle avec exactement ces valeurs (horodatages de création et de
 * modification ignorés) ? null si elle n'existe pas. Sans filtre de ferme : une ligne d'une autre
 * ferme ou de la bibliothèque n'est jamais identique (ferme_id diffère), et rien de ses valeurs
 * n'est rendu.
 */
async function identique(tx: TransactionDb, table: TableEcrite, ligne: Ligne, id: string): Promise<boolean | null> {
  const r = await tx.execute<{ identique: boolean }>(
    sql`SELECT (${colonnes(table, 'r')}) IS NOT DISTINCT FROM (${colonnes(table, 't')}) AS identique
        FROM ${sql.identifier(table)} t, ${enregistrement(table, ligne)}
        WHERE t.id = ${id}::uuid`,
  );
  const l = r.rows[0];
  return l === undefined ? null : l.identique;
}

/** La ligne `id` existe-t-elle dans la ferme `fermeId` ? */
async function deLaFerme(tx: TransactionDb, table: TableEcrite, id: string, fermeId: string): Promise<boolean> {
  const r = await tx.execute<{ existe: boolean }>(
    sql`SELECT EXISTS (SELECT 1 FROM ${sql.identifier(table)} WHERE id = ${id}::uuid AND ferme_id = ${fermeId}::uuid) AS existe`,
  );
  return r.rows[0]?.existe === true;
}

/**
 * Ligne `table` d'identifiant `id`, visible par la ferme (la sienne ; ou la bibliothèque commune
 * si `bibliotheque`), verrouillée (FOR SHARE) ; undefined si elle n'existe pas OU si elle est
 * d'une autre ferme (T10d), même une autre ferme du même utilisateur.
 */
/** Tables qu'une ligne de structure peut désigner. */
type TableReferencee = 'zone' | 'emplacement' | 'famille' | 'espece' | 'saison' | 'secteur_irrigation';

async function reference(
  tx: TransactionDb,
  table: TableReferencee,
  id: string,
  fermeId: string,
  bibliotheque: boolean,
): Promise<{ readonly supprimee: boolean; readonly famille_id: string | null } | undefined> {
  const famille = table === 'espece' ? sql`famille_id::text` : sql`NULL::text`;
  const r = await tx.execute<{ supprimee: boolean; famille_id: string | null }>(
    sql`SELECT supprime_le IS NOT NULL AS supprimee, ${famille} AS famille_id
        FROM ${sql.identifier(table)} WHERE id = ${id}::uuid AND ${visibleParLaFerme(fermeId, bibliotheque)} FOR SHARE`,
  );
  return r.rows[0];
}

/** Référence obligatoirement active : null si elle l'est, sinon le refus (« <libellé> introuvable » ou « … supprimé(e) »). */
async function active(
  tx: TransactionDb,
  table: TableReferencee,
  id: string,
  fermeId: string,
  bibliotheque: boolean,
  libelle: string,
  supprimee: string,
): Promise<Refus | null> {
  const l = await reference(tx, table, id, fermeId, bibliotheque);
  if (l === undefined) return invalide(`${libelle} introuvable`, fermeId);
  return l.supprimee ? invalide(supprimee, fermeId) : null;
}

/** Une requête EXISTS paramétrée (constantes de ce fichier et paramètres) : vrai si elle trouve. */
async function existe(tx: TransactionDb, requete: SQL): Promise<boolean> {
  const r = await tx.execute<{ existe: boolean }>(sql`SELECT EXISTS (${requete}) AS existe`);
  return r.rows[0]?.existe === true;
}

/** `parente` est-elle `zoneId` ou l'une de ses sous-zones (dans la ferme) ? Une zone ne se range pas dans sa propre descendance. */
async function boucleDeZones(tx: TransactionDb, zoneId: string, parente: string, fermeId: string): Promise<boolean> {
  const r = await tx.execute<{ boucle: boolean }>(
    sql`WITH RECURSIVE ancetres(id, profondeur) AS (
          SELECT ${parente}::uuid, 0
          UNION ALL
          SELECT z.zone_parente_id, a.profondeur + 1 FROM zone z JOIN ancetres a ON z.id = a.id
          WHERE z.ferme_id = ${fermeId}::uuid AND z.zone_parente_id IS NOT NULL AND a.profondeur < ${PROFONDEUR_MAX_ZONES}
        )
        SELECT EXISTS (SELECT 1 FROM ancetres WHERE id = ${zoneId}::uuid) AS boucle`,
  );
  return r.rows[0]?.boucle === true;
}

/** Séries prévues ou en cours, non supprimées, de la ferme, dont `colonne` vaut `id`. */
const seriesActives = (colonne: 'espece_id' | 'variete_id' | 'saison_id', id: string, fermeId: string): SQL =>
  sql`SELECT 1 FROM serie s WHERE s.${sql.identifier(colonne)} = ${id}::uuid AND s.ferme_id = ${fermeId}::uuid
        AND s.supprime_le IS NULL AND s.statut IN ${STATUTS_ACTIFS}`;

/** Date du jour dans le fuseau de la ferme, à l'heure du serveur (`maintenant`). */
const jourDeLaFerme = (fermeId: string, maintenant: Date): SQL =>
  sql`(${maintenant}::timestamptz AT TIME ZONE (SELECT f.fuseau_horaire FROM ferme f WHERE f.id = ${fermeId}::uuid))::date`;

/**
 * Plantation `p` encore en place : sans date d'arrachage, ou arrachage prévu après la date du jour
 * (relecture T10s), le jour étant celui du fuseau de la ferme à l'heure du serveur (`maintenant`).
 */
const enPlace = (fermeId: string, maintenant: Date): SQL =>
  sql`(p.date_arrachage IS NULL OR p.date_arrachage > ${jourDeLaFerme(fermeId, maintenant)})`;

/** Plantations en place, non supprimées, de la ferme, dont `colonne` vaut `id`. */
const plantationsEnPlace = (colonne: 'espece_id' | 'variete_id', id: string, fermeId: string, maintenant: Date): SQL =>
  sql`SELECT 1 FROM plantation p WHERE p.${sql.identifier(colonne)} = ${id}::uuid AND p.ferme_id = ${fermeId}::uuid
        AND p.supprime_le IS NULL AND ${enPlace(fermeId, maintenant)}`;

/** Nombre de lignes que trouve la requête paramétrée `requete` (constantes de ce fichier et paramètres). */
async function compter(tx: TransactionDb, requete: SQL): Promise<number> {
  const r = await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM (${requete}) t`);
  return r.rows[0]?.n ?? 0;
}

/**
 * T10t : assolements actifs de la ferme dont `colonne` vaut `id` ; seulement ceux d'une saison
 * NON TERMINÉE (fin ≥ date du jour dans le fuseau de la ferme) si `nonTerminees`. Les assolements
 * d'une saison terminée sont l'historique : ils restent actifs et n'empêchent rien.
 */
function assolementsActifs(colonne: 'zone_id' | 'emplacement_id' | 'saison_id' | 'espece_id' | 'famille_id', id: string, fermeId: string, maintenant: Date, nonTerminees: boolean): SQL {
  const saison = nonTerminees
    ? sql`AND EXISTS (SELECT 1 FROM saison sa WHERE sa.id = a.saison_id AND sa.ferme_id = a.ferme_id AND sa.fin >= ${jourDeLaFerme(fermeId, maintenant)})`
    : sql``;
  return sql`SELECT 1 FROM assolement a WHERE a.${sql.identifier(colonne)} = ${id}::uuid AND a.ferme_id = ${fermeId}::uuid
               AND a.supprime_le IS NULL ${saison}`;
}

/** « 1 assolement », « 2 assolements » : le nombre en chiffres, le nom accordé. */
const quantite = (n: number, singulier: string, pluriel: string): string => `${String(n)} ${n > 1 ? pluriel : singulier}`;

/** « a », « a et b », « a, b et c ». */
function enumerer(parties: readonly string[]): string {
  if (parties.length <= 1) return parties.join('');
  return `${parties.slice(0, -1).join(', ')} et ${parties.at(-1) ?? ''}`;
}

/** Assolements d'une saison en cours ou à venir, comptés pour un message (« 2 assolements d’une saison en cours ou à venir »). */
const assolementsDuPlan = (n: number): string => `${quantite(n, 'assolement', 'assolements')} d’une saison en cours ou à venir`;

/** Un bâtiment non supprimé de la ferme abrite-t-il la zone `zoneId` ? */
function abritee(tx: TransactionDb, zoneId: string, fermeId: string): Promise<boolean> {
  return existe(tx, sql`SELECT 1 FROM batiment b WHERE b.zone_id = ${zoneId}::uuid AND b.ferme_id = ${fermeId}::uuid AND b.supprime_le IS NULL`);
}

/**
 * Zone abritée par le bâtiment `l` (T28s, Q31) : de la ferme, non supprimée (verrouillée FOR SHARE,
 * comme le fait le déclencheur de la base avant de lire son contour), sans contour, et pas déjà
 * abritée par un autre bâtiment non supprimé. null si tout va bien.
 */
async function verifierZoneAbritee(tx: TransactionDb, zoneId: string, batimentId: string, fermeId: string): Promise<Refus | null> {
  const r = await tx.execute<{ supprimee: boolean; a_contour: boolean }>(
    sql`SELECT supprime_le IS NOT NULL AS supprimee, contour IS NOT NULL AS a_contour
        FROM zone WHERE id = ${zoneId}::uuid AND ${visibleParLaFerme(fermeId, false)} FOR SHARE`,
  );
  const zone = r.rows[0];
  if (zone === undefined) return invalide('zone introuvable', fermeId);
  if (zone.supprimee) return invalide('zone supprimée', fermeId);
  if (zone.a_contour) return invalide(PRECISION_ZONE_A_UN_CONTOUR, fermeId);
  const autre = await existe(
    tx,
    sql`SELECT 1 FROM batiment b WHERE b.zone_id = ${zoneId}::uuid AND b.ferme_id = ${fermeId}::uuid AND b.supprime_le IS NULL AND b.id <> ${batimentId}::uuid`,
  );
  return autre ? invalide(PRECISION_ZONE_DEJA_ABRITEE, fermeId) : null;
}

/** T127 : les colonnes de la grille d'un bâtiment `b`, et la serre que le cœur en lit (cases absentes ou raccourcies). */
const COLONNES_GRILLE = sql`b.longueur_m::float8 AS longueur_m, b.largeur_m::float8 AS largeur_m, b.nb_chapelles, b.nb_troncons, b.largeur_allee_m::float8 AS largeur_allee_m, b.grille_detail`;
type LigneGrille = Record<'longueur_m' | 'largeur_m' | 'nb_chapelles' | 'nb_troncons' | 'largeur_allee_m', number | null> & { readonly grille_detail: unknown };
function serreDe(l: Ligne | LigneGrille): GrilleSerre {
  const nombre = (v: unknown): number | null => (typeof v === 'number' ? v : null);
  return {
    longueurM: nombre(l.longueur_m) ?? 0,
    largeurM: nombre(l.largeur_m) ?? 0,
    nbChapelles: nombre(l.nb_chapelles),
    nbTroncons: nombre(l.nb_troncons),
    largeurAlleeM: nombre(l.largeur_allee_m),
    grilleDetail: lireGrilleDetail(l.grille_detail),
  };
}
/** T127 : ces chapelles manquent-elles à la serre, sur ce tronçon ? (Une grille simple les a toutes.) */
const chapellesAbsentes = (serre: GrilleSerre, debut: number | null, fin: number | null, troncon: number | null): boolean =>
  serre.grilleDetail !== null && debut !== null && fin !== null && placeDansLaGrille(serre, debut, fin, troncon ?? 1) === null;

/**
 * T127 : une serre dont le détail de la grille change ne raccourcit pas une case où une zone de la ferme est posée. Vu à l'écriture : la
 * zone se replace d'abord (comme la porte du téléphone, exigerPlacesGardees). null si tout va bien.
 */
async function verifierPlacesGardees(tx: TransactionDb, avant: Ligne, l: Ligne, fermeId: string): Promise<Refus | null> {
  if (avant.supprime_le != null || typeof l.zone_id !== 'string' || avant.zone_id !== l.zone_id) return null;
  const r = await tx.execute<{ nom: string; chapelle_debut: number; chapelle_fin: number; troncon: number | null }>(
    sql`SELECT z.nom, z.chapelle_debut, z.chapelle_fin, z.troncon FROM zone z
        WHERE z.zone_parente_id = ${l.zone_id}::uuid AND z.ferme_id = ${fermeId}::uuid AND z.supprime_le IS NULL
          AND z.chapelle_debut IS NOT NULL AND z.chapelle_fin IS NOT NULL ORDER BY z.chapelle_debut, z.nom`,
  );
  const [serreAvant, serreApres] = [serreDe(avant), serreDe(l)];
  const f = r.rows.find((z) => placeReduite(serreAvant, serreApres, z.chapelle_debut, z.chapelle_fin, z.troncon ?? 1));
  return f === undefined ? null : invalide(precisionFilleReduite(f.nom, f.chapelle_debut, f.chapelle_fin, f.troncon ?? 1), fermeId);
}

/**
 * T112b : chapelles et tronçon d'une zone (déjà de bonne forme, structure-lignes.ts) dans la grille du bâtiment non supprimé, de la
 * ferme, qui abrite sa zone parente : fin ≤ nb_chapelles, tronçon ≤ nb_troncons (1 si nul). Sans parente, ou parente sans serre à
 * grille : ni chapelles ni tronçon. null si tout va bien (ou si la zone n'a pas de place).
 */
async function verifierPlaceDansLaSerre(tx: TransactionDb, l: Ligne, parente: string | null, fermeId: string): Promise<Refus | null> {
  const nombre = (v: unknown): number | null => (typeof v === 'number' ? v : null);
  const debut = nombre(l.chapelle_debut);
  const fin = nombre(l.chapelle_fin);
  const troncon = nombre(l.troncon);
  if (debut === null && fin === null && troncon === null) return null;
  if (parente === null) return invalide(PRECISION_CHAPELLES_SANS_PARENTE, fermeId);
  const r = await tx.execute<LigneGrille>(
    sql`SELECT ${COLONNES_GRILLE} FROM batiment b
        WHERE b.zone_id = ${parente}::uuid AND b.ferme_id = ${fermeId}::uuid AND b.supprime_le IS NULL FOR SHARE`,
  );
  const serre = r.rows[0];
  if (serre?.nb_chapelles == null) return invalide(PRECISION_PARENTE_SANS_GRILLE, fermeId);
  if (debut !== null && fin !== null && fin > serre.nb_chapelles) return invalide(precisionChapellesHorsSerre(debut, fin, serre.nb_chapelles), fermeId);
  const troncons = serre.nb_troncons ?? 1;
  if (troncon !== null && troncon > troncons) return invalide(precisionTronconHorsSerre(troncon, troncons), fermeId);
  return chapellesAbsentes(serreDe(serre), debut, fin, troncon) ? invalide(precisionChapellesAbsentes(Number(debut), Number(fin), troncon ?? 1), fermeId) : null;
}

/** T112c : lignes notées par le lot pour sa fin (id de zone → index de sa dernière écriture et ferme). */
export type ZonesNotees = Map<string, { readonly index: number; readonly fermeId: string }>;

/**
 * T112c : ce que le lot vérifie une fois tout écrit (verifierStructureFinDeLot). `zones` : zones posées, déplacées ou rétablies dans
 * une serre (constat 2b, chevauchement) ; `modules` : zones dont un bâtiment a changé la grille, ou qu'il a cessé d'abriter (constat 1).
 * Vérifier en fin de lot laisse le téléphone écrire dans l'ordre qu'il veut (retrait d'une serre et de ses zones, permutation de zones),
 * pourvu que l'état final soit cohérent.
 */
export interface FinDeLotStructure {
  readonly zones: ZonesNotees;
  readonly modules: ZonesNotees;
  /** T152 : gouttières à revoir en fin de lot (hors-sol.ts). */
  readonly horsSol: SuiviHorsSol;
}

/** Ce qu'une écriture de structure note pour la fin du lot, et son index dans le lot. */
export interface SuiviDuLot extends FinDeLotStructure {
  readonly index: number;
}

/** La zone `l` (validée, écrite) est-elle posée, déplacée ou rétablie dans une serre par rapport à `avant` (null : création) ? */
function zonePlacee(table: TableEcrite, l: Ligne, avant: Ligne | null): boolean {
  if (table !== 'zone' || l.supprime_le !== null || l.chapelle_debut == null) return false;
  if (avant === null || avant.supprime_le != null) return true;
  return ['zone_parente_id', ...COLONNES_PLACE_ZONE].some((c) => !memeValeur(l[c], avant[c]));
}

/**
 * Zones dont les filles sont à revoir après l'écriture du bâtiment `l` (`avant` : null à la création) : celle qu'il abritait, vivant,
 * et n'abrite plus (supprimé, détaché, abrité ailleurs) ; celle qu'il abrite après, si sa grille change pour elle.
 */
function modulesTouches(table: TableEcrite, l: Ligne, avant: Ligne | null): string[] {
  if (table !== 'batiment') return [];
  const zoneDe = (x: Ligne | null): string | null => (x !== null && x.supprime_le == null && typeof x.zone_id === 'string' ? x.zone_id : null);
  const ancienne = zoneDe(avant);
  const nouvelle = zoneDe(l);
  const grilleChange = ancienne !== nouvelle || !memeValeur(l.nb_chapelles, avant?.nb_chapelles) || !memeValeur(l.nb_troncons, avant?.nb_troncons) || !memeValeur(l.grille_detail, avant?.grille_detail);
  return [...(ancienne !== null && ancienne !== nouvelle ? [ancienne] : []), ...(nouvelle !== null && grilleChange ? [nouvelle] : [])];
}

/** Note dans `suivi` ce que l'écriture de `l` (après `avant`) demande de vérifier en fin de lot. */
function noter(suivi: SuiviDuLot, table: TableEcrite, l: Ligne, avant: Ligne | null, fermeId: string): void {
  const note = { index: suivi.index, fermeId };
  if (table === 'emplacement') noterEmplacement(suivi.horsSol, l, avant, note);
  if (zonePlacee(table, l, avant)) suivi.zones.set(String(l.id), note);
  for (const z of modulesTouches(table, l, avant)) suivi.modules.set(z, note);
}

/** « « A » », « « A » et « B » », « « A », « B », « C » et 2 autres » : les noms des zones, trois au plus. */
function nomsDeZones(noms: readonly string[]): string {
  const cites = noms.slice(0, 3).map((n) => `« ${n} »`);
  const reste = noms.length - cites.length;
  return enumerer(reste > 0 ? [...cites, `${String(reste)} ${reste > 1 ? 'autres' : 'autre'}`] : cites);
}

/**
 * T112c (constat 1) : les zones filles vivantes de `zoneId`, de la ferme, qui ont une place tiennent dans la grille du bâtiment
 * vivant qui abrite `zoneId` APRÈS le lot ; sans bâtiment, ou sans grille, aucune fille ne garde de place. Une fille sans chapelles ni
 * tronçon (téléphone d'avant la mise à jour) ne retient rien. null si tout va bien.
 */
async function verifierFillesDansLaGrille(tx: TransactionDb, zoneId: string, fermeId: string): Promise<Refus | null> {
  const b = await tx.execute<LigneGrille>(
    sql`SELECT ${COLONNES_GRILLE} FROM batiment b WHERE b.zone_id = ${zoneId}::uuid AND b.ferme_id = ${fermeId}::uuid AND b.supprime_le IS NULL`,
  );
  const serre = b.rows[0];
  const r = await tx.execute<{ nom: string; chapelle_debut: number | null; chapelle_fin: number | null; troncon: number | null }>(
    sql`SELECT z.nom, z.chapelle_debut, z.chapelle_fin, z.troncon FROM zone z
        WHERE z.zone_parente_id = ${zoneId}::uuid AND z.ferme_id = ${fermeId}::uuid AND z.supprime_le IS NULL
          AND (z.chapelle_debut IS NOT NULL OR z.chapelle_fin IS NOT NULL OR z.troncon IS NOT NULL)
        ORDER BY z.chapelle_debut NULLS LAST, z.nom`,
  );
  if (r.rows.length === 0) return null;
  if (serre?.nb_chapelles == null) return invalide(precisionFillesSansSerre(nomsDeZones(r.rows.map((f) => f.nom)), r.rows.length), fermeId);
  const troncons = serre.nb_troncons ?? 1;
  for (const f of r.rows) {
    if (f.chapelle_debut !== null && f.chapelle_fin !== null && f.chapelle_fin > serre.nb_chapelles) {
      return invalide(precisionFilleHorsChapelles(f.nom, f.chapelle_debut, f.chapelle_fin, serre.nb_chapelles), fermeId);
    }
    if ((f.troncon ?? 1) > troncons) return invalide(precisionFilleHorsTroncons(f.nom, f.troncon ?? 1, troncons), fermeId);
    if (chapellesAbsentes(serreDe(serre), f.chapelle_debut, f.chapelle_fin, f.troncon)) {
      return invalide(precisionFilleCaseAbsente(f.nom, Number(f.chapelle_debut), Number(f.chapelle_fin), f.troncon ?? 1), fermeId);
    }
  }
  return null;
}

/**
 * T112c : vérifications de fin de lot (FinDeLotStructure), la dernière écriture notée d'abord : c'est elle qui est refusée. D'abord la
 * grille des modules (constat 1), puis le chevauchement des zones (constat 2b : mêmes chapelles sur le même tronçon, nul = 1, sous la
 * même parente ; seules les zones posées, déplacées ou rétablies par le lot sont examinées, si bien qu'un chevauchement d'avant T112c
 * ne bloque pas un simple renommage). null si tout va bien, sinon l'index de l'écriture fautive et le refus.
 */
export async function verifierStructureFinDeLot(tx: TransactionDb, fin: FinDeLotStructure): Promise<{ readonly index: number; readonly refus: Refus } | null> {
  const parIndex = (m: ZonesNotees) => [...m.entries()].sort(([, a], [, b]) => b.index - a.index);
  for (const [zoneId, { index, fermeId }] of parIndex(fin.modules)) {
    const refus = await verifierFillesDansLaGrille(tx, zoneId, fermeId);
    if (refus !== null) return { index, refus };
  }
  for (const [id, { index, fermeId }] of parIndex(fin.zones)) {
    const r = await tx.execute<{ nom: string; chapelle_debut: number; chapelle_fin: number }>(
      sql`SELECT a.nom, a.chapelle_debut, a.chapelle_fin FROM zone z JOIN zone a
            ON a.zone_parente_id = z.zone_parente_id AND a.ferme_id = z.ferme_id AND a.id <> z.id AND a.supprime_le IS NULL
           AND a.chapelle_debut IS NOT NULL AND a.chapelle_fin IS NOT NULL
           AND a.chapelle_debut <= z.chapelle_fin AND a.chapelle_fin >= z.chapelle_debut AND COALESCE(a.troncon, 1) = COALESCE(z.troncon, 1)
          WHERE z.id = ${id}::uuid AND z.ferme_id = ${fermeId}::uuid AND z.supprime_le IS NULL AND z.zone_parente_id IS NOT NULL
            AND z.chapelle_debut IS NOT NULL AND z.chapelle_fin IS NOT NULL
          ORDER BY a.chapelle_debut, a.nom LIMIT 1`,
    );
    const autre = r.rows[0];
    if (autre !== undefined) return { index, refus: invalide(precisionChevauchement(autre.nom, autre.chapelle_debut, autre.chapelle_fin), fermeId) };
  }
  return null;
}

/**
 * Suppression douce (décisions du chef) : refusée tant que la ligne sert encore. null si elle est
 * libre, sinon le refus qui dit pourquoi.
 */
async function verifierLibre(tx: TransactionDb, table: TableEcrite, id: string, fermeId: string, maintenant: Date): Promise<Refus | null> {
  switch (table) {
    case 'emplacement': {
      // Occupation non supprimée d'une série active ou d'une plantation en place ; une occupation
      // supprimée plus haut dans le même lot ne compte plus.
      const occupe = await existe(
        tx,
        sql`SELECT 1 FROM occupation o
            LEFT JOIN serie s ON s.id = o.serie_id AND s.ferme_id = o.ferme_id
            LEFT JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id
            WHERE o.emplacement_id = ${id}::uuid AND o.ferme_id = ${fermeId}::uuid AND o.supprime_le IS NULL
              AND ((s.id IS NOT NULL AND s.supprime_le IS NULL AND s.statut IN ${STATUTS_ACTIFS})
                OR (p.id IS NOT NULL AND p.supprime_le IS NULL AND ${enPlace(fermeId, maintenant)}))`,
      );
      if (occupe) return invalide('cet emplacement est occupé par une culture prévue, en cours ou en place : libérez-le avant de le supprimer', fermeId);
      // T10t : un assolement actif d'une saison non terminée le retient aussi.
      const n = await compter(tx, assolementsActifs('emplacement_id', id, fermeId, maintenant, true));
      return n > 0 ? invalide(`cet emplacement est encore prévu dans ${assolementsDuPlan(n)} : retirez-le d’abord du plan de la saison`, fermeId) : null;
    }
    case 'zone': {
      // T28s (relecture T28a n°2) : une zone abritée par un bâtiment non supprimé ne se supprime pas ;
      // un bâtiment supprimé ou détaché plus haut dans le même lot ne l'abrite plus.
      if (await abritee(tx, id, fermeId)) return invalide(PRECISION_ZONE_ABRITEE_SUPPRIMEE, fermeId);
      const pleine =
        (await existe(tx, sql`SELECT 1 FROM emplacement e WHERE e.zone_id = ${id}::uuid AND e.ferme_id = ${fermeId}::uuid AND e.supprime_le IS NULL`)) ||
        (await existe(tx, sql`SELECT 1 FROM zone z WHERE z.zone_parente_id = ${id}::uuid AND z.ferme_id = ${fermeId}::uuid AND z.supprime_le IS NULL`));
      if (pleine) return invalide('cette zone contient encore des emplacements ou des sous-zones : supprimez-les d’abord', fermeId);
      // T112c (constat 3) : un événement d'état d'abri de la ferme qui désigne la zone (annulations et corrections comprises) est un
      // historique : la zone ne se retire pas (le journal ne se réécrit pas). Un événement d'une autre ferme ne compte pas.
      const historique = await existe(
        tx,
        sql`SELECT 1 FROM evenement e WHERE e.ferme_id = ${fermeId}::uuid AND e.type = 'etat_abri' AND lower(e.detail ->> 'zoneId') = lower(${id})`,
      );
      if (historique) return invalide(PRECISION_HISTORIQUE_ETAT_ABRI, fermeId);
      // T10t : un assolement actif d'une saison non terminée la retient aussi.
      const n = await compter(tx, assolementsActifs('zone_id', id, fermeId, maintenant, true));
      return n > 0 ? invalide(`cette zone est encore prévue dans ${assolementsDuPlan(n)} : retirez-la d’abord du plan de la saison`, fermeId) : null;
    }
    case 'espece': {
      const utilisee = (await existe(tx, seriesActives('espece_id', id, fermeId))) || (await existe(tx, plantationsEnPlace('espece_id', id, fermeId, maintenant)));
      if (utilisee) return invalide('cette espèce est cultivée dans une série prévue ou en cours, ou une plantation en place', fermeId);
      // T10t : ses variétés et ses itinéraires actifs, et les assolements actifs d'une saison non
      // terminée, la retiennent ; le message compte ce qui bloque.
      const varietes = await compter(tx, sql`SELECT 1 FROM variete v WHERE v.espece_id = ${id}::uuid AND v.ferme_id = ${fermeId}::uuid AND v.supprime_le IS NULL`);
      const itineraires = await compter(
        tx,
        sql`SELECT 1 FROM itineraire i WHERE i.espece_id = ${id}::uuid AND i.ferme_id = ${fermeId}::uuid AND i.supprime_le IS NULL`,
      );
      const assolements = await compter(tx, assolementsActifs('espece_id', id, fermeId, maintenant, true));
      const parties = [
        ...(varietes > 0 ? [quantite(varietes, 'variété', 'variétés')] : []),
        ...(itineraires > 0 ? [quantite(itineraires, 'itinéraire', 'itinéraires')] : []),
        ...(assolements > 0 ? [assolementsDuPlan(assolements)] : []),
      ];
      return parties.length > 0 ? invalide(`cette espèce sert encore à ${enumerer(parties)}`, fermeId) : null;
    }
    case 'variete': {
      const utilisee = (await existe(tx, seriesActives('variete_id', id, fermeId))) || (await existe(tx, plantationsEnPlace('variete_id', id, fermeId, maintenant)));
      return utilisee ? invalide('cette variété est cultivée dans une série prévue ou en cours, ou une plantation en place', fermeId) : null;
    }
    case 'famille': {
      const utilisee = await existe(tx, sql`SELECT 1 FROM espece e WHERE e.famille_id = ${id}::uuid AND e.ferme_id = ${fermeId}::uuid AND e.supprime_le IS NULL`);
      if (utilisee) return invalide('cette famille contient encore des espèces de la ferme : supprimez-les ou rangez-les ailleurs d’abord', fermeId);
      // T10t (contre-relecture, F1) : les assolements actifs d'une saison non terminée qui la
      // désignent la retiennent aussi, même sans espèce.
      const n = await compter(tx, assolementsActifs('famille_id', id, fermeId, maintenant, true));
      return n > 0 ? invalide(`cette famille est encore prévue dans ${assolementsDuPlan(n)} : retirez-la d’abord du plan de la saison`, fermeId) : null;
    }
    case 'saison': {
      const utilisee = await existe(tx, seriesActives('saison_id', id, fermeId));
      if (utilisee) return invalide('cette saison contient encore des séries prévues ou en cours', fermeId);
      // T10t : son plan la retient, qu'elle soit terminée ou non.
      const n = await compter(tx, assolementsActifs('saison_id', id, fermeId, maintenant, false));
      return n > 0 ? invalide(`le plan de cette saison contient encore ${quantite(n, 'assolement', 'assolements')} : videz-le d’abord`, fermeId) : null;
    }
    case 'secteur_irrigation': {
      // T57 : une vanne qui arrose encore (lien non supprimé, sans fin ou fini aujourd'hui ou après,
      // jour du fuseau de la ferme) ne se supprime pas ; un lien fermé ou supprimé plus haut dans le
      // même lot ne la retient plus.
      const n = await compter(
        tx,
        sql`SELECT 1 FROM secteur_emplacement se WHERE se.secteur_irrigation_id = ${id}::uuid AND se.ferme_id = ${fermeId}::uuid
              AND se.supprime_le IS NULL AND (se.au IS NULL OR se.au >= ${jourDeLaFerme(fermeId, maintenant)})`,
      );
      return n > 0 ? invalide(`cette vanne arrose encore ${quantite(n, 'emplacement', 'emplacements')} : retirez-les d’abord`, fermeId) : null;
    }
    case 'batiment':
      // Supprimer le bâtiment d'une zone : la zone et ses planches restent, la zone redevient « pas placée ».
      // Relecture T61 : un bâtiment qui range encore des outils ou des places ne se retire pas.
      return verifierRangementVide(tx, 'batiment_id', id, fermeId);
    case 'assolement':
    case 'secteur_emplacement':
      return null;
  }
}

/**
 * Références de la ligne validée, relues en base : à la création, à un rétablissement, ou quand
 * la colonne change (une référence supprimée depuis ne bloque pas une modification sans rapport).
 * Ensuite, une suppression douce exige une ligne libre. null si tout va bien.
 */
async function verifierEnBase(tx: TransactionDb, table: TableEcrite, l: Ligne, avant: Ligne | null, maintenant: Date): Promise<Refus | null> {
  const f = String(l.ferme_id);
  const retablie = avant?.supprime_le != null && l.supprime_le === null;
  const differe = (c: string): boolean => avant !== null && JSON.stringify(l[c] ?? null) !== JSON.stringify(avant[c] ?? null);
  // T10t (relecture du chef, failles A et C) : un assolement qui change de saison (un assolement
  // passé rangé dans le plan en cours) revérifie toutes ses références, comme un rétablissement.
  const revue = table === 'assolement' && differe('saison_id');
  const change = (c: string): boolean => avant === null || retablie || revue || differe(c);
  const valeur = (c: string): string | null => {
    const x = l[c];
    return typeof x === 'string' ? x : null;
  };
  const verifier = async (
    c: string,
    cible: TableReferencee,
    bibliotheque: boolean,
    libelle: string,
    supprimee: string,
  ): Promise<Refus | null> => {
    const id = valeur(c);
    return id === null || !change(c) ? null : active(tx, cible, id, f, bibliotheque, libelle, supprimee);
  };

  let refus: Refus | null = null;
  switch (table) {
    case 'zone': {
      refus = await verifier('zone_parente_id', 'zone', false, 'zone parente', 'zone parente supprimée');
      const parente = valeur('zone_parente_id');
      if (refus === null && avant !== null && parente !== null && change('zone_parente_id') && (await boucleDeZones(tx, String(l.id), parente, f))) {
        refus = invalide('une zone ne se range pas dans l’une de ses sous-zones', f);
      }
      // T112b : la place de la zone dans la serre de sa parente, revue à la création, au rétablissement, ou quand la parente ou la
      // place change (la serre d'un module créée plus haut dans le même lot compte).
      if (refus === null && l.supprime_le === null && ['zone_parente_id', 'chapelle_debut', 'chapelle_fin', 'troncon'].some(change)) {
        refus = await verifierPlaceDansLaSerre(tx, l, parente, f);
      }
      if (refus === null && l.contour !== null && change('contour')) {
        // T28s : la règle complète du cœur, avec ce que la base seule sait (un bâtiment abrite la zone).
        const v = validerPlacement({ table: 'zone', ligne: l, abritee: await abritee(tx, String(l.id), f) });
        if (!v.ok) refus = refusDuPlacement(v.erreur, f);
      }
      break;
    }
    case 'batiment': {
      const zone = valeur('zone_id');
      if (zone !== null && l.supprime_le === null && change('zone_id')) refus = await verifierZoneAbritee(tx, zone, String(l.id), f);
      if (refus === null && avant !== null && l.supprime_le === null && differe('grille_detail')) refus = await verifierPlacesGardees(tx, avant, l, f);
      break;
    }
    case 'emplacement': {
      refus = await verifier('zone_id', 'zone', false, 'zone', 'zone supprimée');
      const remplace = Array.isArray(l.remplace) ? (l.remplace as string[]) : [];
      // Q27 (T10t) : code unique par zone parmi les emplacements en service de la ferme, sans casse ni
      // espaces autour (comme l'index emplacement_zone_code_actif_idx, qui reste le dernier rempart) ;
      // vérifié à la création, au rétablissement, ou quand le code ou la zone change. Un emplacement
      // supprimé plus haut dans le même lot ne retient plus son code.
      // T10t (décision D) : une planche retirée (actif_au renseigné) ne réserve plus son code ; la
      // remettre en service (actif_au vidé) revérifie le code.
      if (refus === null && l.supprime_le === null && l.actif_au === null && (change('code') || change('zone_id') || change('actif_au'))) {
        const pris = await existe(
          tx,
          sql`SELECT 1 FROM emplacement e WHERE e.ferme_id = ${f}::uuid AND e.zone_id = ${String(l.zone_id)}::uuid
                AND lower(trim(e.code)) = lower(trim(${String(l.code)})) AND e.supprime_le IS NULL AND e.actif_au IS NULL AND e.id <> ${String(l.id)}::uuid`,
        );
        if (pris) refus = invalide('ce code existe déjà dans cette zone : choisissez-en un autre', f);
      }
      if (refus === null && remplace.length > 0 && change('remplace')) {
        // Un emplacement remplacé est souvent supprimé (planches redessinées) : seule son appartenance à la ferme compte.
        const r = await tx.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM (
                SELECT id FROM emplacement WHERE id = ANY(${sql.param(remplace)}::uuid[]) AND ferme_id = ${f}::uuid FOR SHARE
              ) t`,
        );
        if (r.rows[0]?.n !== remplace.length) refus = invalide('emplacement remplacé introuvable', f);
      }
      break;
    }
    case 'espece': {
      refus = await verifier('famille_id', 'famille', true, 'famille', 'famille supprimée');
      // T10t : la famille est copiée dans l'assolement ; elle ne change pas tant que des assolements
      // actifs d'une saison non terminée désignent l'espèce (l'historique garde la famille de l'époque).
      if (refus === null && avant !== null && l.famille_id !== avant.famille_id) {
        const n = await compter(tx, assolementsActifs('espece_id', String(l.id), f, maintenant, true));
        if (n > 0) refus = invalide(`cette espèce figure dans ${assolementsDuPlan(n)} : sa famille ne change pas tant qu’elle y figure`, f);
      }
      break;
    }
    case 'variete':
      refus = await verifier('espece_id', 'espece', true, 'espèce', 'espèce supprimée');
      break;
    case 'assolement': {
      refus =
        (await verifier('saison_id', 'saison', false, 'saison', 'saison supprimée')) ??
        (await verifier('zone_id', 'zone', false, 'zone', 'zone supprimée')) ??
        (await verifier('emplacement_id', 'emplacement', false, 'emplacement', 'emplacement supprimé')) ??
        (await verifier('famille_id', 'famille', true, 'famille', 'famille supprimée'));
      const espece = valeur('espece_id');
      if (refus === null && espece !== null && (change('espece_id') || change('famille_id'))) {
        const e = await reference(tx, 'espece', espece, f, true);
        if (e === undefined) refus = invalide('espèce introuvable', f);
        else if (e.supprimee) refus = invalide('espèce supprimée', f);
        else if (e.famille_id !== l.famille_id) refus = invalide('l’espèce n’est pas de cette famille', f);
      }
      break;
    }
    case 'saison': {
      // T10t (décision B) : prolonger une saison terminée (sa fin passe d'avant le jour à ce jour ou
      // après, jour du fuseau de la ferme) remet son plan en cours : refusé si des assolements actifs
      // de ce plan désignent une zone, un emplacement, une espèce ou une famille (F2) supprimés, ou
      // une espèce dont la famille n'est plus la leur (l'historique peut l'avoir laissé ainsi).
      const finAvant = avant === null ? null : avant.fin;
      if (avant !== null && typeof finAvant === 'string' && typeof l.fin === 'string' && differe('fin')) {
        const jour = jourDeLaFerme(f, maintenant);
        const prolongee = await existe(tx, sql`SELECT 1 WHERE ${finAvant}::date < ${jour} AND ${jour} <= ${l.fin}::date`);
        if (prolongee) {
          const n = await compter(
            tx,
            sql`SELECT 1 FROM assolement a
                LEFT JOIN zone z ON z.id = a.zone_id
                LEFT JOIN emplacement em ON em.id = a.emplacement_id
                LEFT JOIN espece sp ON sp.id = a.espece_id
                LEFT JOIN famille fa ON fa.id = a.famille_id
                WHERE a.saison_id = ${String(l.id)}::uuid AND a.ferme_id = ${f}::uuid AND a.supprime_le IS NULL
                  AND (z.supprime_le IS NOT NULL OR em.supprime_le IS NOT NULL OR sp.supprime_le IS NOT NULL OR fa.supprime_le IS NOT NULL
                       OR (sp.id IS NOT NULL AND sp.famille_id IS DISTINCT FROM a.famille_id))`,
          );
          if (n > 0) {
            refus = invalide(`prolonger cette saison remettrait en cours ${quantite(n, 'assolement', 'assolements')} sur un élément supprimé ou une espèce changée de famille`, f);
          }
        }
      }
      break;
    }
    case 'famille':
      break;
    case 'secteur_irrigation': {
      // T57 : un numéro de vanne par ferme parmi les vannes non supprimées (comme l'index
      // secteur_irrigation_numero_actif_idx, dernier rempart) : à la création, au rétablissement, ou
      // quand le numéro change. Une vanne supprimée plus haut dans le même lot libère le sien.
      if (l.supprime_le === null && change('numero_vanne')) {
        const pris = await existe(
          tx,
          sql`SELECT 1 FROM secteur_irrigation s WHERE s.ferme_id = ${f}::uuid AND s.numero_vanne = ${Number(l.numero_vanne)}
                AND s.supprime_le IS NULL AND s.id <> ${String(l.id)}::uuid`,
        );
        if (pris) refus = invalide('ce numéro de vanne existe déjà : choisissez-en un autre', f);
      }
      break;
    }
    case 'secteur_emplacement': {
      refus =
        (await verifier('secteur_irrigation_id', 'secteur_irrigation', false, 'vanne', 'vanne supprimée')) ??
        (await verifier('emplacement_id', 'emplacement', false, 'emplacement', 'emplacement supprimé'));
      // T57 : deux liens non supprimés de la même vanne au même emplacement ne se chevauchent pas.
      const touche = ['secteur_irrigation_id', 'emplacement_id', 'du', 'au'].some(change);
      if (refus === null && l.supprime_le === null && touche) {
        const chevauche = await existe(
          tx,
          sql`SELECT 1 FROM secteur_emplacement se WHERE se.ferme_id = ${f}::uuid AND se.id <> ${String(l.id)}::uuid AND se.supprime_le IS NULL
                AND se.secteur_irrigation_id = ${String(l.secteur_irrigation_id)}::uuid AND se.emplacement_id = ${String(l.emplacement_id)}::uuid
                AND se.du <= COALESCE(${valeur('au')}::date, 'infinity'::date) AND COALESCE(se.au, 'infinity'::date) >= ${String(l.du)}::date`,
        );
        if (chevauche) refus = invalide('cet emplacement est déjà arrosé par cette vanne sur cette période', f);
      }
      break;
    }
  }
  if (refus !== null) return refus;
  const suppression = avant !== null && avant.supprime_le == null && l.supprime_le !== null;
  return suppression ? verifierLibre(tx, table, String(l.id), f, maintenant) : null;
}

/** Ligne d'historique de `ligneId` (après écriture) ; `avant` : texte JSON de la ligne d'avant. */
async function historiser(
  tx: TransactionDb,
  ctx: Contexte,
  table: TableEcrite,
  ligneId: string,
  fermeId: string,
  auteurId: Id<'Utilisateur'>,
  maintenant: Date,
  operation: 'creation' | 'modification' | 'suppression',
  avant: string | null,
): Promise<void> {
  await tx.insert(modification).values({
    id: ctx.nouvelId(),
    fermeId: fermeId as Id<'Ferme'>,
    nomTable: NOM_ENTITE[table],
    ligneId,
    auteurId,
    horodatage: maintenant,
    operation,
    // Texte rendu par Postgres, relu tel quel : aucune valeur ne passe par un nombre JavaScript.
    avant: avant === null ? null : sql`${avant}::jsonb`,
    // La ligne écrite, telle que Postgres la rend en JSON (colonnes snake_case).
    apres: sql`(SELECT to_jsonb(l) FROM ${sql.identifier(table)} l WHERE l.id = ${ligneId}::uuid)`,
    propositionId: null,
    creeLe: maintenant,
    modifieLe: maintenant,
  });
}

/** INSERT de la ligne validée, depuis l'objet JSON aux colonnes de la table. true si écrite. */
async function inserer(tx: TransactionDb, table: TableEcrite, ligne: Ligne, maintenant: Date): Promise<boolean> {
  const ecrite = await tx.execute<{ id: string }>(
    sql`INSERT INTO ${sql.identifier(table)} (${sql.join(
      COLONNES_STRUCTURE[table].map((c) => sql.identifier(c)),
      sql`, `,
    )}, cree_le, modifie_le)
        SELECT ${colonnes(table, 'r')}, ${maintenant}::timestamptz, ${maintenant}::timestamptz FROM ${enregistrement(table, ligne)}
        ON CONFLICT (id) DO NOTHING
        RETURNING id::text AS id`,
  );
  return ecrite.rows.length > 0;
}

/** PUT : création. Renvoi identique accepté sans rien écrire ; même id, autres valeurs : refusé. */
async function creer(
  tx: TransactionDb,
  ctx: Contexte,
  e: EcritureStructureRecue,
  fermeDonnee: string | null,
  gerees: ReadonlySet<string>,
  auteurId: Id<'Utilisateur'>,
  suivi: SuiviDuLot,
): Promise<Refus | null> {
  const v = validerStructure(e.table, { ...e.donnees, id: e.id });
  if (!v.ok) return refusDeLigne(v, fermeDonnee);
  const ligne = v.ligne;
  const id = String(ligne.id);
  // ferme_id lu par les règles de la ligne (UUID non nul), déjà vérifié parmi les fermes de l'utilisateur (upload.ts).
  const fermeId = String(ligne.ferme_id);
  // Comme une série (T10e) : une ligne se crée active.
  if (ligne.supprime_le !== null) return invalide(PRECISION_CREEE_SUPPRIMEE, fermeId);

  const existante = await identique(tx, e.table, ligne, id);
  if (existante !== null) {
    // Même id, autres valeurs, ou ligne d'une autre ferme ou de la bibliothèque : refusé. Le refus
    // ne porte la ferme que si la ligne existante est la sienne (rien sur une autre ferme).
    if (existante) return null;
    return invalide(PRECISION_EXISTE_DEJA, (await deLaFerme(tx, e.table, id, fermeId)) ? fermeId : null);
  }

  const maintenant = ctx.maintenant();
  const refus =
    droitsDuProfil(e.table, ligne, null, fermeId, gerees) ??
    (await droitsDuPlacement(tx, e.table, ligne, null, fermeId, gerees)) ??
    (await verifierEnBase(tx, e.table, ligne, null, maintenant));
  if (refus !== null) return refus;

  if (!(await inserer(tx, e.table, ligne, maintenant))) {
    // Écrite entre-temps par un envoi concurrent : même règle que le renvoi.
    if ((await identique(tx, e.table, ligne, id)) === true) return null;
    return invalide(PRECISION_EXISTE_DEJA, (await deLaFerme(tx, e.table, id, fermeId)) ? fermeId : null);
  }
  await historiser(tx, ctx, e.table, id, fermeId, auteurId, maintenant, 'creation', null);
  noter(suivi, e.table, ligne, null, fermeId);
  return null;
}

/**
 * PATCH : modification d'une ligne de la ferme (suppression douce et rétablissement compris).
 * Ligne introuvable, d'une autre ferme ou de la bibliothèque : même refus, sans ferme (T10d). Un
 * PATCH qui ne change rien est accepté sans rien écrire (renvoi après une réponse perdue).
 */
async function modifier(
  tx: TransactionDb,
  ctx: Contexte,
  e: EcritureStructureRecue,
  fermes: ReadonlySet<string>,
  gerees: ReadonlySet<string>,
  auteurId: Id<'Utilisateur'>,
  suivi: SuiviDuLot,
): Promise<Refus | null> {
  if (!estUuid(e.id) || fermes.size === 0) return invalide(PRECISION_INTROUVABLE, null);
  // Ferme dans la requête du verrou : une ligne d'une autre ferme ou de la bibliothèque (ferme_id
  // nul) n'est ni lue ni verrouillée.
  const r = await tx.execute<{ l: Ligne; texte: string }>(
    sql`SELECT to_jsonb(t) AS l, to_jsonb(t)::text AS texte FROM ${sql.identifier(e.table)} t
        WHERE t.id = ${e.id.toLowerCase()}::uuid AND t.ferme_id = ANY(${sql.param([...fermes])}::uuid[])
        FOR UPDATE`,
  );
  const existante = r.rows[0];
  if (existante === undefined) return invalide(PRECISION_INTROUVABLE, null);
  const avant = existante.l;
  const fermeId = String(avant.ferme_id);

  // Une ligne ne change pas de ferme (ni vers une autre, ni vers la bibliothèque).
  const fermeDemandee = e.donnees.ferme_id;
  if (fermeDemandee !== undefined && (typeof fermeDemandee !== 'string' || fermeDemandee.toLowerCase() !== fermeId)) {
    if (estUuid(fermeDemandee) && !fermes.has(fermeDemandee.toLowerCase())) return { motif: 'ferme_interdite', fermeId: fermeDemandee.toLowerCase() };
    return invalide(PRECISION_CHANGE_DE_FERME, fermeId);
  }

  // Seules les colonnes écrites par le téléphone sont reprises de la ligne existante (les autres
  // restent en base, intactes), et une colonne inconnue REÇUE est toujours refusée. Le contour
  // et le profil de croissance existants (jsonb, rendus en tableau ou en objet) sont remis en
  // texte JSON, la seule forme qu'une valeur reçue peut avoir (structure-lignes.ts) : un tableau
  // ou un objet forgé dans les données reste refusé.
  const colonnesEcrites = new Set(COLONNES_STRUCTURE[e.table]);
  const base = Object.fromEntries(
    Object.entries(avant)
      .filter(([c]) => colonnesEcrites.has(c))
      .map(([c, x]) => [c, COLONNES_TEXTE_JSON.has(c) && x !== null ? JSON.stringify(x) : x]),
  );
  const fusion: Record<string, unknown> = { ...base, ...e.donnees, id: avant.id };
  // T51 : un téléphone d'avant T51 ne connaît pas nombre_pains ; quand il change une gouttière en
  // planche ou en rang sans le dire, les pains existants s'effacent avec la sorte (un nombre de
  // pains REÇU hors gouttière reste refusé).
  if (e.table === 'emplacement' && !Object.hasOwn(e.donnees, 'nombre_pains') && fusion.sorte !== 'gouttiere') fusion.nombre_pains = null;
  const v = validerStructure(e.table, fusion);
  if (!v.ok) return refusDeLigne(v, fermeId);
  const ligne = v.ligne;
  const id = String(ligne.id);

  if ((await identique(tx, e.table, ligne, id)) === true) return null;

  const maintenant = ctx.maintenant();
  const refus =
    droitsDuProfil(e.table, ligne, avant, fermeId, gerees) ??
    (await droitsDuPlacement(tx, e.table, ligne, avant, fermeId, gerees)) ??
    (await verifierEnBase(tx, e.table, ligne, avant, maintenant));
  if (refus !== null) return refus;

  await tx.execute(
    sql`UPDATE ${sql.identifier(e.table)} t SET (${sql.join(
      COLONNES_STRUCTURE[e.table].map((c) => sql.identifier(c)),
      sql`, `,
    )}, modifie_le) = (SELECT ${colonnes(e.table, 'r')}, ${maintenant}::timestamptz FROM ${enregistrement(e.table, ligne)})
        WHERE t.id = ${id}::uuid`,
  );
  const suppression = avant.supprime_le == null && ligne.supprime_le !== null;
  await historiser(tx, ctx, e.table, id, fermeId, auteurId, maintenant, suppression ? 'suppression' : 'modification', existante.texte);
  noter(suivi, e.table, ligne, avant, fermeId);
  return null;
}

/**
 * Écriture sur une table de structure (PUT ou PATCH), dans la transaction du lot : null si
 * acceptée, sinon le refus. `fermeDonnee` : ferme déclarée par les données (déjà vérifiée parmi
 * celles de l'utilisateur pour un PUT). `gerees` : fermes dont l'auteur est gérant actif, relues
 * en base pour ce lot (T28s, Q31 : seul le gérant place). `suivi` : ce que le lot vérifie une fois écrit (T112c : grille des modules, chevauchements).
 */
export async function ecrireStructure(
  tx: TransactionDb,
  ctx: Contexte,
  e: EcritureStructureRecue,
  fermeDonnee: string | null,
  fermes: ReadonlySet<string>,
  gerees: ReadonlySet<string>,
  auteurId: Id<'Utilisateur'>,
  suivi: SuiviDuLot,
): Promise<Refus | null> {
  // Un id glissé dans les données : colonne inconnue (l'id est celui de l'écriture).
  if (Object.hasOwn(e.donnees, 'id')) return refusDuCoeur(ID_GLISSE, fermeDonnee);
  if (e.op === 'PATCH') return modifier(tx, ctx, e, fermes, gerees, auteurId, suivi);
  return creer(tx, ctx, e, fermeDonnee, gerees, auteurId, suivi);
}
