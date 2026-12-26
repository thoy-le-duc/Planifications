/**
 * Séries, plantations pérennes (T142) et occupations écrites par le téléphone (T10e, écran de T12).
 * Contrats : en-têtes de serie.integration.test.ts et plantation.integration.test.ts.
 *
 * Les règles d'une ligne sont celles du cœur (`validerSerie`, `validerOccupation`, @planif/core),
 * rejouées sur la ligne COMPLÈTE (pour un PATCH : ligne existante + colonnes reçues) ; les dates
 * prévues d'une série valent celles que le cœur calcule (principe 2). Ce fichier ajoute ce qui
 * demande la base : le renvoi identique, l'appartenance des références à la ferme, la cohérence
 * espèce ↔ variété ↔ itinéraire, la cohérence série ↔ occupations en fin de lot, et l'historique
 * (`modification`, écrit par le serveur seul).
 *
 * Le serveur ne croit jamais le téléphone : chaque identifiant reçu est relu en base (requêtes
 * paramétrées ; tables et colonnes sont des constantes de ce fichier), la ferme est filtrée dans
 * la requête même du verrou (T10d), et une ligne d'une autre ferme se comporte exactement comme
 * une ligne inexistante.
 *
 * Tout se fait dans la transaction du lot (upload.ts), sous le verrou de chaque ferme touchée :
 * deux lots sur une même ferme passent l'un après l'autre, le second voit les écritures du premier.
 * Les lignes sont écrites depuis un objet JSON aux colonnes de la table
 * (`jsonb_populate_record`) : les types sont ceux de Postgres, et la comparaison d'un renvoi se
 * fait en SQL, colonne par colonne (jsonb, numeric, timestamptz comparés par valeur).
 */
import {
  validerOccupation,
  validerOccupationDePlantation,
  validerPlantation,
  validerSerie,
  verifierDensiteSurEmplacement,
  type Id,
  type Occupation,
  type Plantation,
  type Serie,
  type SorteEmplacement,
} from '@planif/core';
import { modification, SORTES_EMPLACEMENT } from '@planif/db';
import { sql, type SQL } from 'drizzle-orm';
import { estUuid } from '../auth/jetons.ts';
import type { Contexte } from '../dependances.ts';
import {
  detailDuCoeur,
  ID_GLISSE,
  PRECISION_CHANGE_DE_FERME,
  PRECISION_CREEE_SUPPRIMEE,
  PRECISION_INTROUVABLE,
  PRECISION_EXISTE_DEJA,
  refusDuCoeur,
} from './messages.ts';
import type { Refus } from './motifs.ts';
import { rangerDatesReelles, sansDatesReelles } from './dates-reelles.ts';
import { aucunesPositions, noterPosition, verifierPositionsFinDeLot, type SuiviPositions } from './position.ts';
import { aucunHorsSol, changeDUnite, noterOccupation, PRECISION_PLACE_DE_PLANTATION, type SuiviHorsSol } from './hors-sol.ts';
import { recoltePerdue } from './recoltes-de-planches.ts';
import { visibleParLaFerme, type TransactionDb } from './references.ts';
import { TABLES_STRUCTURE } from './structure-lignes.ts';

/** Tables de la planification ouvertes au téléphone (T10e ; T142 : les plantations pérennes). */
export const TABLES_SERIE = new Set(['serie', 'plantation', 'occupation']);

type TableSerie = 'serie' | 'plantation' | 'occupation';

/** Colonnes écrites (sans cree_le ni modifie_le, remplies par le serveur). */
const COLONNES: Readonly<Record<TableSerie, readonly string[]>> = {
  serie: [
    'id',
    'ferme_id',
    'saison_id',
    'espece_id',
    'variete_id',
    'itineraire_id',
    'parametres',
    'ancre_type',
    'ancre_date',
    'prevu_semis_pepiniere',
    'prevu_mise_en_place',
    'prevu_debut_recolte',
    'prevu_fin_recolte',
    'longueur_m',
    'nombre_plants',
    'statut',
    'rotation_acceptee',
    'supprime_le',
  ],
  plantation: ['id', 'ferme_id', 'espece_id', 'variete_id', 'date_plantation', 'precision_date', 'nombre_plants', 'date_arrachage', 'supprime_le'],
  occupation: [
    'id',
    'ferme_id',
    'emplacement_id',
    'serie_id',
    'plantation_id',
    'evenement_id',
    'longueur_m',
    'nombre_places',
    'position_m',
    'prevu_du',
    'prevu_au',
    'reel_du',
    'reel_au',
    'supprime_le',
  ],
};

const NOM_ENTITE: Readonly<Record<TableSerie, 'Serie' | 'Plantation' | 'Occupation'>> = { serie: 'Serie', plantation: 'Plantation', occupation: 'Occupation' };

/** Écriture reçue sur `serie`, `plantation` ou `occupation` : id de l'écriture PowerSync et colonnes (sans confiance). */
export interface EcritureSerieRecue {
  readonly op: 'PUT' | 'PATCH';
  readonly table: TableSerie;
  readonly id: string;
  readonly donnees: Readonly<Record<string, unknown>>;
}

/**
 * Séries et plantations (T142) touchées par le lot, pour la vérification de fin de lot : identifiant →
 * index de la dernière écriture qui l'a touchée (celle qui porte le refus).
 */
export interface SeriesTouchees {
  readonly series: Map<string, number>;
  readonly plantations: Map<string, number>;
  /** T142 : plantations dont une occupation est supprimée par le lot : elles doivent l'être aussi. */
  readonly planchesRetirees: Map<string, number>;
  /** T178 : plantations supprimées ou redatées par le lot : leurs récoltes doivent garder une culture (`recoltePerdue`). */
  readonly recoltesAJuger: Map<string, { readonly index: number; readonly geste: 'suppression' | 'date' }>;
  /** T178 : les occupations d'avant le lot, par identifiant ; null : créée par lui. */
  readonly occupationsAvant: Map<string, Ligne | null>;
  /** T154 : plantations dont une planche est partie, arrachée : elles gardent les autres, et restent. */
  readonly separees: Map<string, number>;
  /** T157 : séries dont les dates réelles se recalculent en fin de lot (dates-reelles.ts) : un réalisé, une récolte ou une occupation les touche. */
  readonly aRanger: Set<string>;
  /** T152 : gouttières et occupations à revoir (hors-sol.ts). */
  readonly horsSol: SuiviHorsSol;
  /** T144 : occupations écrites avec leur position sur la planche, à revoir (position.ts). */
  readonly positions: SuiviPositions;
}
export const aucuneTouchee = (): SeriesTouchees => ({ series: new Map(), plantations: new Map(), planchesRetirees: new Map(), recoltesAJuger: new Map(), occupationsAvant: new Map(), separees: new Map(), aRanger: new Set(), horsSol: aucunHorsSol(), positions: aucunesPositions() });

type Ligne = Readonly<Record<string, unknown>>;

const invalide = (precision: string, fermeId: string | null): Refus => ({ motif: 'ecriture_invalide', precision, fermeId });
/** Série enregistrée que le cœur ne relit pas (ne devrait pas arriver) : le détail va au journal. */
const PRECISION_SERIE_ILLISIBLE = 'la série enregistrée est illisible';
const PRECISION_PLANTATION_ILLISIBLE = 'la plantation enregistrée est illisible';

/** Ce qui reste possible est dit en entier par l'écran ; ici, l'essentiel (refus_synchro : 200 caractères). */
const recolteSansCulture = (date: string, geste: 'suppression' | 'date'): string => {
  const [annee, mois, jour] = date.split('-');
  const suite = geste === 'suppression' ? 'arrachez la plantation, ou notez d’abord la culture qui était là' : 'choisissez une date plus tôt, ou notez d’abord la culture qui était là';
  return `la récolte du ${String(jour)}/${String(mois)}/${String(annee)} n’aurait plus de culture : ${suite}`;
};

/** Statuts d'une série qui retient sa place et sa culture (T10s : structure.ts en tient compte pour une suppression). */
const STATUTS_ACTIFS: ReadonlySet<string> = new Set(['prevue', 'en_cours']);

const estTableSerie = (table: string): table is TableSerie => TABLES_SERIE.has(table);

/** Colonnes de `table`, sauf `sauf`, préfixées par `alias`, séparées par des virgules. */
function colonnes(table: TableSerie, alias: string, sauf: readonly string[] = []): SQL {
  return sql.join(
    COLONNES[table].filter((c) => !sauf.includes(c)).map((c) => sql`${sql.identifier(alias)}.${sql.identifier(c)}`),
    sql`, `,
  );
}

const iso = (instant: number | null): string | null => (instant === null ? null : new Date(instant).toISOString());

/** Ligne `serie` aux colonnes de Postgres, depuis la série validée par le cœur. */
function ligneSerie(s: Serie): Ligne {
  const r = s.rotationAcceptee;
  return {
    id: s.id,
    ferme_id: s.fermeId,
    saison_id: s.saisonId,
    espece_id: s.especeId,
    variete_id: s.varieteId,
    itineraire_id: s.itineraireId,
    parametres: s.parametres,
    ancre_type: s.ancre.type,
    ancre_date: s.ancre.date,
    prevu_semis_pepiniere: s.datesPrevues.semisPepiniere ?? null,
    prevu_mise_en_place: s.datesPrevues.miseEnPlace,
    prevu_debut_recolte: s.datesPrevues.debutRecolte,
    prevu_fin_recolte: s.datesPrevues.finRecolte,
    longueur_m: s.taille.unite === 'longueur' ? s.taille.longueurM : null,
    nombre_plants: s.taille.unite === 'plants' ? s.taille.nombrePlants : null,
    statut: s.statut,
    rotation_acceptee: r === undefined ? null : { famille: r.familleId, delai_ans: r.delaiAns, le: iso(r.le) },
    supprime_le: iso(s.supprimeLe),
  };
}

/** Ligne `plantation` aux colonnes de Postgres, depuis la plantation validée par le cœur. */
function lignePlantation(p: Plantation): Ligne {
  return {
    id: p.id,
    ferme_id: p.fermeId,
    espece_id: p.especeId,
    variete_id: p.varieteId,
    date_plantation: p.datePlantation,
    precision_date: p.precisionDate ?? 'jour',
    nombre_plants: p.nombrePlants,
    date_arrachage: p.dateArrachage,
    supprime_le: iso(p.supprimeLe),
  };
}

/** Ligne `occupation` aux colonnes de Postgres, depuis l'occupation validée par le cœur. */
function ligneOccupation(o: Occupation): Ligne {
  return {
    id: o.id,
    ferme_id: o.fermeId,
    emplacement_id: o.emplacementId,
    serie_id: o.occupant.sorte === 'serie' ? o.occupant.serieId : null,
    plantation_id: o.occupant.sorte === 'plantation' ? o.occupant.plantationId : null,
    evenement_id: null,
    longueur_m: o.place.unite === 'longueur' ? o.place.longueurM : null,
    nombre_places: o.place.unite === 'places' ? o.place.nombrePlaces : null,
    position_m: o.positionM,
    prevu_du: o.prevuDu,
    prevu_au: o.prevuAu,
    reel_du: o.reel?.du ?? null,
    reel_au: o.reel?.au ?? null,
    supprime_le: iso(o.supprimeLe),
  };
}

/** Colonnes qu'un PATCH ne change pas sur l'occupation d'une plantation (T142). */
const PLACE_FIGEE = ['emplacement_id', 'longueur_m', 'nombre_places', 'position_m'];

/** `jsonb_populate_record` de `ligne` sur le type ligne de `table`, sous l'alias r. */
function enregistrement(table: TableSerie, ligne: Ligne): SQL {
  return sql`jsonb_populate_record(NULL::${sql.identifier(table)}, ${JSON.stringify(ligne)}::jsonb) r`;
}

/**
 * La ligne `id` existe-t-elle avec exactement ces valeurs (horodatages de création et de
 * modification ignorés ; T157 : les dates réelles d'une occupation de série aussi, que le serveur
 * calcule : sinon un lot renvoyé après une réponse perdue serait refusé) ? null si elle n'existe pas. Sans filtre de ferme : une ligne d'une autre
 * ferme n'est jamais identique (ferme_id diffère), et rien de ses valeurs n'est rendu.
 */
async function identique(tx: TransactionDb, table: TableSerie, ligne: Ligne, id: string): Promise<boolean | null> {
  const calculees = table === 'occupation' && ligne.serie_id != null ? ['reel_du', 'reel_au'] : [];
  const r = await tx.execute<{ identique: boolean }>(
    sql`SELECT (${colonnes(table, 'r', calculees)}) IS NOT DISTINCT FROM (${colonnes(table, 't', calculees)}) AS identique
        FROM ${sql.identifier(table)} t, ${enregistrement(table, ligne)}
        WHERE t.id = ${id}::uuid`,
  );
  const l = r.rows[0];
  return l === undefined ? null : l.identique;
}

/**
 * Ligne `table` d'identifiant `id`, visible par la ferme (la sienne ; ou la bibliothèque commune
 * si `bibliotheque`), verrouillée (FOR SHARE) ; undefined si elle n'existe pas OU si elle est
 * d'une autre ferme (T10d). `extra` : colonnes lues en plus (constantes de ce fichier).
 */
async function reference(
  tx: TransactionDb,
  table: 'saison' | 'espece' | 'variete' | 'itineraire' | 'emplacement' | 'famille',
  id: string,
  fermeId: string,
  bibliotheque: boolean,
  extra: SQL = sql``,
): Promise<{ readonly supprimee: boolean; readonly espece_id?: string } | undefined> {
  const r = await tx.execute<{ supprimee: boolean; espece_id?: string }>(
    sql`SELECT supprime_le IS NOT NULL AS supprimee ${extra}
        FROM ${sql.identifier(table)} WHERE id = ${id}::uuid AND ${visibleParLaFerme(fermeId, bibliotheque)} FOR SHARE`,
  );
  return r.rows[0];
}

/** Ce qu'un PATCH change dans les références d'une série (tout, pour une création). */
interface Changements {
  readonly saison: boolean;
  readonly culture: boolean;
  /**
   * La série est créée ou change d'itinéraire : l'itinéraire doit être actif. Sinon (décision 9
   * du chef, T23), un itinéraire supprimé depuis ne bloque pas la série, qui garde son instantané.
   */
  readonly itineraire: boolean;
  readonly rotation: boolean;
}

/** Espèce et variété de la ferme ou de la bibliothèque, non supprimées, la variété de cette espèce. */
async function verifierCulture(tx: TransactionDb, x: Serie | Plantation, quoi: 'série' | 'plantation'): Promise<Refus | null> {
  const f = x.fermeId;
  const espece = await reference(tx, 'espece', x.especeId, f, true);
  if (espece === undefined) return invalide('espèce introuvable', f);
  if (espece.supprimee) return invalide('espèce supprimée', f);
  if (x.varieteId === null) return null;
  const variete = await reference(tx, 'variete', x.varieteId, f, true, sql`, espece_id::text AS espece_id`);
  if (variete === undefined) return invalide('variété introuvable', f);
  if (variete.supprimee) return invalide('variété supprimée', f);
  return variete.espece_id === x.especeId ? null : invalide(`variété d'une autre espèce que celle de la ${quoi}`, f);
}

/**
 * Références d'une série : saison de la ferme ; espèce, variété et itinéraire de la ferme ou de
 * la bibliothèque, non supprimés, la variété et l'itinéraire de l'espèce de la série (décision 5
 * du chef) ; famille de la décision de rotation visible par la ferme.
 */
async function verifierReferencesSerie(tx: TransactionDb, s: Serie, c: Changements): Promise<Refus | null> {
  const f = s.fermeId;
  if (c.saison) {
    const saison = await reference(tx, 'saison', s.saisonId, f, false);
    if (saison === undefined) return invalide('saison introuvable', f);
    if (saison.supprimee) return invalide('saison supprimée', f);
  }
  if (c.culture) {
    const refus = await verifierCulture(tx, s, 'série');
    if (refus !== null) return refus;
    const itineraire = await reference(tx, 'itineraire', s.itineraireId, f, true, sql`, espece_id::text AS espece_id`);
    if (itineraire === undefined) return invalide('itinéraire introuvable', f);
    if (itineraire.supprimee && c.itineraire) return invalide('itinéraire supprimé', f);
    if (itineraire.espece_id !== s.especeId) return invalide("itinéraire d'une autre espèce que celle de la série", f);
  }
  if (c.rotation && s.rotationAcceptee !== undefined) {
    const famille = await reference(tx, 'famille', s.rotationAcceptee.familleId, f, true);
    if (famille === undefined) return invalide('famille de la décision de rotation introuvable', f);
  }
  return null;
}

/**
 * Série `serieId` de la ferme, verrouillée (FOR SHARE), validée par le cœur ; ou le refus
 * (introuvable ou d'une autre ferme : même réponse).
 */
async function serieDeLaFerme(tx: TransactionDb, serieId: string, fermeId: string): Promise<{ readonly serie: Serie } | { readonly refus: Refus }> {
  const r = await tx.execute<{ l: Ligne }>(
    sql`SELECT to_jsonb(s) AS l FROM serie s WHERE s.id = ${serieId}::uuid AND s.ferme_id = ${fermeId}::uuid FOR SHARE`,
  );
  const ligne = r.rows[0]?.l;
  if (ligne === undefined) return { refus: invalide('série introuvable', fermeId) };
  const lecture = validerSerie(ligne);
  if (!lecture.ok) return { refus: { ...invalide(PRECISION_SERIE_ILLISIBLE, fermeId), detail: detailDuCoeur(lecture.erreur) } };
  return { serie: lecture.valeur };
}

/** T142 : plantation `plantationId` de la ferme, comme `serieDeLaFerme`. */
async function plantationDeLaFerme(tx: TransactionDb, plantationId: string, fermeId: string): Promise<{ readonly plantation: Plantation } | { readonly refus: Refus }> {
  const r = await tx.execute<{ l: Ligne }>(
    sql`SELECT to_jsonb(p) AS l FROM plantation p WHERE p.id = ${plantationId}::uuid AND p.ferme_id = ${fermeId}::uuid FOR SHARE`,
  );
  const ligne = r.rows[0]?.l;
  if (ligne === undefined) return { refus: invalide('plantation introuvable', fermeId) };
  const lecture = validerPlantation(ligne);
  if (!lecture.ok) return { refus: { ...invalide(PRECISION_PLANTATION_ILLISIBLE, fermeId), detail: detailDuCoeur(lecture.erreur) } };
  return { plantation: lecture.valeur };
}

/** Ligne validée par le cœur (colonnes de Postgres) et la série ou la plantation qu'elle touche ; ou le refus. */
type Validee =
  | { readonly ligne: Ligne; readonly valeur: Serie | Plantation | Occupation; readonly touchee: { readonly sorte: 'series' | 'plantations'; readonly id: string } }
  | { readonly refus: Refus };

/**
 * Règles du cœur sur la ligne complète. Une occupation est validée avec sa série telle qu'elle est
 * à ce point du lot, sans ses dates : celles-ci se vérifient en fin de lot (decision 1 du chef),
 * une fois la série et toutes ses occupations écrites, quel que soit leur ordre dans le lot.
 */
async function valider(tx: TransactionDb, table: TableSerie, entree: Ligne, fermeId: string): Promise<Validee> {
  if (table === 'serie') {
    const lecture = validerSerie(entree);
    if (!lecture.ok) return { refus: refusDuCoeur(lecture.erreur, fermeId) };
    return { ligne: ligneSerie(lecture.valeur), valeur: lecture.valeur, touchee: { sorte: 'series', id: lecture.valeur.id } };
  }
  if (table === 'plantation') {
    const lecture = validerPlantation(entree);
    if (!lecture.ok) return { refus: refusDuCoeur(lecture.erreur, fermeId) };
    return { ligne: lignePlantation(lecture.valeur), valeur: lecture.valeur, touchee: { sorte: 'plantations', id: lecture.valeur.id } };
  }
  if (entree.plantation_id != null && entree.serie_id == null) {
    if (!estUuid(entree.plantation_id)) return { refus: invalide('plantation illisible', fermeId) };
    const p = await plantationDeLaFerme(tx, entree.plantation_id.toLowerCase(), fermeId);
    if ('refus' in p) return p;
    const lecture = validerOccupationDePlantation(entree, p.plantation, { datesDeLaPlantation: false });
    if (!lecture.ok) return { refus: refusDuCoeur(lecture.erreur, fermeId) };
    return { ligne: ligneOccupation(lecture.valeur), valeur: lecture.valeur, touchee: { sorte: 'plantations', id: p.plantation.id } };
  }
  const serieId = entree.serie_id;
  if (!estUuid(serieId)) return { refus: invalide('série manquante ou illisible', fermeId) };
  const serie = await serieDeLaFerme(tx, serieId.toLowerCase(), fermeId);
  if ('refus' in serie) return serie;
  const lecture = validerOccupation(entree, serie.serie, { datesDeLaSerie: false });
  if (!lecture.ok) return { refus: refusDuCoeur(lecture.erreur, fermeId) };
  return { ligne: ligneOccupation(lecture.valeur), valeur: lecture.valeur, touchee: { sorte: 'series', id: serie.serie.id } };
}

/** Ligne d'historique de `ligneId` (après écriture) ; `avant` : texte JSON de la ligne d'avant. */
async function historiser(
  tx: TransactionDb,
  ctx: Contexte,
  table: TableSerie,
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
    ligneId: ligneId as Id<'Serie'>,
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

/** PUT : création. Renvoi identique accepté sans rien écrire ; même id, autres valeurs : refusé. */
async function creer(
  tx: TransactionDb,
  ctx: Contexte,
  e: EcritureSerieRecue,
  fermeDonnee: string | null,
  auteurId: Id<'Utilisateur'>,
  touchees: SeriesTouchees,
  index: number,
): Promise<Refus | null> {
  if (fermeDonnee === null) return invalide('ferme manquante ou illisible', null);
  const fermeId = fermeDonnee;
  const recues = e.table === 'occupation' && e.donnees.serie_id != null ? sansDatesReelles(e.donnees, null) : e.donnees;
  const validee = await valider(tx, e.table, { ...recues, id: e.id }, fermeId);
  if ('refus' in validee) return validee.refus;
  const { ligne, valeur, touchee } = validee;
  // Décision 6 du chef : une ligne se crée active.
  if (valeur.supprimeLe !== null) return invalide(PRECISION_CREEE_SUPPRIMEE, fermeId);

  const existante = await identique(tx, e.table, ligne, valeur.id);
  if (existante !== null) {
    // Décision 4 du chef : même id, autres valeurs (ou ligne d'une autre ferme) → ecriture_invalide.
    return existante ? null : invalide(PRECISION_EXISTE_DEJA, fermeId);
  }

  if (e.table === 'serie') {
    const refus = await verifierReferencesSerie(tx, valeur as Serie, { saison: true, culture: true, itineraire: true, rotation: true });
    if (refus !== null) return refus;
  } else if (e.table === 'plantation') {
    const refus = await verifierCulture(tx, valeur as Plantation, 'plantation');
    if (refus !== null) return refus;
  } else {
    const refus = await verifierEmplacement(tx, valeur as Occupation);
    if (refus !== null) return refus;
  }

  const maintenant = ctx.maintenant();
  const ecrite = await tx.execute<{ id: string }>(
    sql`INSERT INTO ${sql.identifier(e.table)} (${sql.join(
      COLONNES[e.table].map((c) => sql.identifier(c)),
      sql`, `,
    )}, cree_le, modifie_le)
        SELECT ${colonnes(e.table, 'r')}, ${maintenant}::timestamptz, ${maintenant}::timestamptz FROM ${enregistrement(e.table, ligne)}
        ON CONFLICT (id) DO NOTHING
        RETURNING id::text AS id`,
  );
  if (ecrite.rows.length === 0) {
    // Écrite entre-temps par un envoi concurrent : même règle que le renvoi.
    return (await identique(tx, e.table, ligne, valeur.id)) === true ? null : invalide(PRECISION_EXISTE_DEJA, fermeId);
  }
  await historiser(tx, ctx, e.table, valeur.id, fermeId, auteurId, maintenant, 'creation', null);
  touchees[touchee.sorte].set(touchee.id, index);
  if (e.table === 'occupation') {
    if (touchee.sorte === 'series') touchees.aRanger.add(touchee.id);
    touchees.occupationsAvant.set(valeur.id, null);
    noterOccupation(touchees.horsSol, ligne, null, ctx.jourServeur(), { index, fermeId });
    noterPosition(touchees.positions, valeur.id, e.donnees, { index, fermeId });
  }
  return null;
}

/** Emplacement d'une occupation : de la ferme, non supprimé. */
async function verifierEmplacement(tx: TransactionDb, o: Occupation): Promise<Refus | null> {
  const emplacement = await reference(tx, 'emplacement', o.emplacementId, o.fermeId, false);
  if (emplacement === undefined) return invalide('emplacement introuvable', o.fermeId);
  if (emplacement.supprimee) return invalide('emplacement supprimé', o.fermeId);
  return null;
}

/** T154 : la plantation a-t-elle une campagne non supprimée (récoltes, rendement) ? */
async function aUneCampagne(tx: TransactionDb, plantationId: string, fermeId: string): Promise<boolean> {
  const r = await tx.execute(sql`SELECT 1 FROM campagne WHERE plantation_id = ${plantationId}::uuid AND ferme_id = ${fermeId}::uuid AND supprime_le IS NULL LIMIT 1`);
  return r.rows.length > 0;
}

/** T154 : une campagne d'une année avant celle de `date`, ou une récolte en vigueur avant `date` ? */
async function dejaCultivee(tx: TransactionDb, plantationId: string, fermeId: string, date: string): Promise<boolean> {
  const r = await tx.execute(
    sql`SELECT 1 FROM campagne c
        WHERE c.plantation_id = ${plantationId}::uuid AND c.ferme_id = ${fermeId}::uuid AND c.supprime_le IS NULL
          AND (c.annee < ${Number(date.slice(0, 4))} OR EXISTS (
            SELECT 1 FROM evenements_en_vigueur v WHERE v.campagne_id = c.id AND v.ferme_id = c.ferme_id AND v.type = 'recolte' AND v.date < ${date}::date))
        LIMIT 1`,
  );
  return r.rows.length > 0;
}

/**
 * T154 — une occupation ne passe d'une plantation à une autre que pour séparer les planches arrachées (en
 * terre → copie arrachée), ou pour annuler cette séparation (copie arrachée → en terre). Les deux sont de la
 * même ferme et disent la même chose : espèce, variété, date et précision. La plantation quittée garde une
 * planche, ou est supprimée : fin de lot.
 */
async function verifierPassage(tx: TransactionDb, avant: Ligne, apres: Ligne, fermeId: string): Promise<Refus | null> {
  const refus = invalide('une planche ne change de plantation que pour être arrachée à part, ou pour annuler cet arrachage', fermeId);
  if (typeof avant.plantation_id !== 'string' || !estUuid(apres.plantation_id) || avant.supprime_le != null || apres.supprime_le != null) return refus;
  const source = await plantationDeLaFerme(tx, avant.plantation_id, fermeId);
  if ('refus' in source) return source.refus;
  const cible = await plantationDeLaFerme(tx, apres.plantation_id, fermeId);
  if ('refus' in cible) return cible.refus;
  const [s, c] = [source.plantation, cible.plantation];
  if (s.supprimeLe !== null || c.supprimeLe !== null) return refus;
  if (s.especeId !== c.especeId || s.varieteId !== c.varieteId || s.datePlantation !== c.datePlantation || s.precisionDate !== c.precisionDate) return refus;
  const separation = s.dateArrachage === null && avant.reel_au == null && c.dateArrachage !== null && apres.reel_au != null;
  const annulation = s.dateArrachage !== null && avant.reel_au != null && c.dateArrachage === null && apres.reel_au == null;
  return separation || annulation ? null : refus;
}

/**
 * PATCH : modification d'une ligne de la ferme (suppression douce, rétablissement compris). Ligne
 * introuvable ou d'une autre ferme : même refus, sans ferme (T10d). Un PATCH qui ne change rien
 * est accepté sans rien écrire (renvoi après une réponse perdue).
 */
async function modifier(
  tx: TransactionDb,
  ctx: Contexte,
  e: EcritureSerieRecue,
  fermes: ReadonlySet<string>,
  auteurId: Id<'Utilisateur'>,
  touchees: SeriesTouchees,
  index: number,
): Promise<Refus | null> {
  if (!estUuid(e.id)) return invalide(PRECISION_INTROUVABLE, null);
  // Ferme dans la requête du verrou : une ligne d'une autre ferme n'est ni lue ni verrouillée.
  const r = await tx.execute<{ l: Ligne; texte: string }>(
    sql`SELECT to_jsonb(t) AS l, to_jsonb(t)::text AS texte FROM ${sql.identifier(e.table)} t
        WHERE t.id = ${e.id.toLowerCase()}::uuid AND t.ferme_id = ANY(${sql.param([...fermes])}::uuid[])
        FOR UPDATE`,
  );
  const existante = r.rows[0];
  if (existante === undefined) return invalide(PRECISION_INTROUVABLE, null);
  const avant = existante.l;
  const fermeId = String(avant.ferme_id);
  // Relecture de sécurité (décision 1) : une couverture ne se modifie pas depuis le téléphone, quoi que
  // contienne le PATCH ; et (T142) une occupation ne passe jamais d'une plantation à autre chose, ni l'inverse.
  if (e.table === 'occupation') {
    if (avant.evenement_id != null || (avant.serie_id == null) === (avant.plantation_id == null)) {
      return invalide("cette occupation n'est pas celle d'une série : elle ne se modifie pas depuis le téléphone", fermeId);
    }
    const recue = e.donnees.plantation_id;
    const voulue = typeof recue === 'string' ? recue.toLowerCase() : recue;
    if (voulue !== undefined && voulue !== avant.plantation_id) {
      const refus = await verifierPassage(tx, avant, { ...avant, ...e.donnees, plantation_id: voulue }, fermeId);
      if (refus !== null) return refus;
    }
    // T142 : seulement ce que l'appli écrit, l'arrachage, l'annulation et le rétablissement. La planche et sa longueur ne bougent plus.
    // T152 : sauf ses mètres qui passent en pains quand la planche est déclarée hors-sol (vérifié en fin de lot).
    const figee = avant.plantation_id == null || changeDUnite(avant, e.donnees) ? undefined : PLACE_FIGEE.find((c) => e.donnees[c] !== undefined && (e.donnees[c] ?? null) !== (avant[c] ?? null));
    if (figee !== undefined) return invalide(PRECISION_PLACE_DE_PLANTATION, fermeId);
  }

  const fermeDemandee = e.donnees.ferme_id;
  if (fermeDemandee !== undefined && (typeof fermeDemandee !== 'string' || fermeDemandee.toLowerCase() !== fermeId)) {
    if (estUuid(fermeDemandee) && !fermes.has(fermeDemandee.toLowerCase())) return { motif: 'ferme_interdite', fermeId: fermeDemandee.toLowerCase() };
    return invalide(PRECISION_CHANGE_DE_FERME, fermeId);
  }

  let recues = e.donnees;
  if (e.table === 'occupation' && avant.serie_id != null) {
    // T157 : passée à une autre série, elle n'emporte pas les dates réelles de l'ancienne.
    const serie = e.donnees.serie_id;
    recues = sansDatesReelles(e.donnees, typeof serie === 'string' && serie.toLowerCase() !== avant.serie_id ? null : avant);
  }
  const validee = await valider(tx, e.table, { ...avant, ...recues, id: avant.id }, fermeId);
  if ('refus' in validee) return validee.refus;
  const { ligne, valeur, touchee } = validee;
  // T154 : une plantation qui a une campagne n'est pas une erreur de saisie ; elle s'arrache.
  if (e.table === 'plantation' && avant.supprime_le === null && valeur.supprimeLe !== null && (await aUneCampagne(tx, valeur.id, fermeId))) {
    return invalide('cette plantation a une campagne de récolte : elle s’arrache, elle ne se supprime pas', fermeId);
  }

  // T154 : on n'a pas planté après une campagne ou une récolte déjà notée ; T178 : une récolte qui ne dit que ses planches se juge en fin de lot.
  if (e.table === 'plantation' && ligne.date_plantation !== avant.date_plantation && (await dejaCultivee(tx, valeur.id, fermeId, String(ligne.date_plantation)))) {
    return invalide('cette date de plantation vient après une campagne ou une récolte déjà notée', fermeId);
  }

  if ((await identique(tx, e.table, ligne, valeur.id)) === true) return null;

  // Rétablissement (décision 2) : toutes les références sont revérifiées, comme si elles changeaient.
  // T10s (relecture) : une série terminée ou abandonnée qui redevient prévue ou en cours se
  // rétablit aussi ; ce qu'elle désigne a pu être supprimé entre-temps (sa place et sa culture ne
  // la retenaient plus). Ses occupations se revérifient en fin de lot (emplacement actif).
  const reactivee = e.table === 'serie' && !STATUTS_ACTIFS.has(String(avant.statut)) && STATUTS_ACTIFS.has(String(ligne.statut));
  const retablie = (avant.supprime_le != null && valeur.supprimeLe === null) || reactivee;
  const change = (colonne: string): boolean => retablie || JSON.stringify(ligne[colonne] ?? null) !== JSON.stringify(avant[colonne] ?? null);
  if (e.table === 'serie') {
    const refus = await verifierReferencesSerie(tx, valeur as Serie, {
      saison: change('saison_id'),
      culture: change('espece_id') || change('variete_id') || change('itineraire_id'),
      // Rétablissement compris : seul un changement réel d'itinéraire exige un itinéraire actif.
      itineraire: JSON.stringify(ligne.itineraire_id ?? null) !== JSON.stringify(avant.itineraire_id ?? null),
      rotation: change('rotation_acceptee'),
    });
    if (refus !== null) return refus;
  } else if (e.table === 'plantation') {
    const refus = change('espece_id') || change('variete_id') ? await verifierCulture(tx, valeur as Plantation, 'plantation') : null;
    if (refus !== null) return refus;
  } else if (change('emplacement_id')) {
    const refus = await verifierEmplacement(tx, valeur as Occupation);
    if (refus !== null) return refus;
  }

  const maintenant = ctx.maintenant();
  await tx.execute(
    sql`UPDATE ${sql.identifier(e.table)} t SET (${sql.join(
      COLONNES[e.table].map((c) => sql.identifier(c)),
      sql`, `,
    )}, modifie_le) = (SELECT ${colonnes(e.table, 'r')}, ${maintenant}::timestamptz FROM ${enregistrement(e.table, ligne)})
        WHERE t.id = ${valeur.id}::uuid`,
  );
  const suppression = avant.supprime_le === null && valeur.supprimeLe !== null;
  await historiser(tx, ctx, e.table, valeur.id, fermeId, auteurId, maintenant, suppression ? 'suppression' : 'modification', existante.texte);
  touchees[touchee.sorte].set(touchee.id, index);
  if (e.table === 'occupation') {
    noterOccupation(touchees.horsSol, ligne, avant, ctx.jourServeur(), { index, fermeId });
    noterPosition(touchees.positions, valeur.id, e.donnees, { index, fermeId });
  }
  if (e.table === 'plantation' && (suppression || ligne.date_plantation !== avant.date_plantation)) touchees.recoltesAJuger.set(valeur.id, { index, geste: suppression ? 'suppression' : 'date' });
  if (e.table === 'occupation' && !touchees.occupationsAvant.has(valeur.id)) touchees.occupationsAvant.set(valeur.id, avant);
  if (suppression && e.table === 'occupation' && touchee.sorte === 'plantations') touchees.planchesRetirees.set(touchee.id, index);
  // Une occupation déplacée vers une autre série laisse l'ancienne à revérifier aussi.
  if (e.table === 'occupation' && typeof avant.serie_id === 'string') touchees.series.set(avant.serie_id, index);
  if (e.table === 'occupation' && touchee.sorte === 'series') touchees.aRanger.add(touchee.id);
  // T154 : de même pour une plantation quittée ; il lui reste au moins une planche, ou elle s'annule en entier.
  if (e.table === 'occupation' && typeof avant.plantation_id === 'string') {
    touchees.plantations.set(avant.plantation_id, index);
    if (avant.plantation_id !== touchee.id && valeur.supprimeLe === null && avant.reel_au == null) touchees.separees.set(avant.plantation_id, index);
  }
  return null;
}

/**
 * Écriture sur `serie` ou `occupation` (PUT ou PATCH), dans la transaction du lot : null si
 * acceptée, sinon le refus. `fermeDonnee` : ferme déclarée par les données (déjà vérifiée parmi
 * celles de l'utilisateur pour un PUT).
 */
export async function ecrireSerie(
  tx: TransactionDb,
  ctx: Contexte,
  e: EcritureSerieRecue,
  fermeDonnee: string | null,
  fermes: ReadonlySet<string>,
  auteurId: Id<'Utilisateur'>,
  touchees: SeriesTouchees,
  index: number,
): Promise<Refus | null> {
  // Un id glissé dans les données : colonne inconnue (l'id est celui de l'écriture).
  if (Object.hasOwn(e.donnees, 'id')) return refusDuCoeur(ID_GLISSE, fermeDonnee);
  if (e.op === 'PATCH') return modifier(tx, ctx, e, fermes, auteurId, touchees, index);
  return creer(tx, ctx, e, fermeDonnee, auteurId, touchees, index);
}

/** T157, fin de lot : les dates réelles des séries touchées, recalculées et historisées. */
export async function rangerSeriesTouchees(tx: TransactionDb, ctx: Contexte, touchees: SeriesTouchees, fermes: ReadonlySet<string>, auteurId: Id<'Utilisateur'>): Promise<void> {
  const maintenant = ctx.maintenant();
  for (const o of await rangerDatesReelles(tx, touchees.aRanger, fermes, maintenant)) {
    await historiser(tx, ctx, 'occupation', o.id, o.fermeId, auteurId, maintenant, 'modification', o.avant);
  }
}

/**
 * Fermes des lignes existantes visées par les PATCH du lot, parmi celles de l'utilisateur : à
 * verrouiller avant toute écriture (le verrou d'une ferme qui n'est pas la sienne n'est jamais
 * pris). La ferme d'une ligne ne change jamais (PATCH de ferme_id refusé) : la lire avant le
 * verrou est sûr.
 */
export async function fermesDesLignesVisees(
  tx: TransactionDb,
  ecritures: readonly { readonly op: string | null; readonly table: string; readonly id: string }[],
  fermes: ReadonlySet<string>,
): Promise<string[]> {
  const trouvees = new Set<string>();
  // T23 : les itinéraires et les types d'intervention se modifient aussi, sous le même verrou ;
  // T10s : le parcellaire et le catalogue de la ferme de même.
  // T52 : les produits phyto de la ferme de même ; T54 : les produits fertilisants.
  for (const table of ['serie', 'plantation', 'occupation', 'itineraire', 'type_intervention', 'produit_phyto', 'produit_fertilisant', 'recette_fertirrigation', ...TABLES_STRUCTURE]) {
    const ids = [...new Set(ecritures.filter((e) => e.table === table && e.op === 'PATCH' && estUuid(e.id)).map((e) => e.id.toLowerCase()))];
    if (ids.length === 0) continue;
    const r = await tx.execute<{ ferme_id: string }>(
      sql`SELECT DISTINCT ferme_id::text AS ferme_id FROM ${sql.identifier(table)}
          WHERE id = ANY(${sql.param(ids)}::uuid[]) AND ferme_id = ANY(${sql.param([...fermes])}::uuid[])`,
    );
    for (const l of r.rows) trouvees.add(l.ferme_id);
  }
  return [...trouvees];
}

const estSorte = (v: unknown): v is SorteEmplacement => typeof v === 'string' && (SORTES_EMPLACEMENT as readonly string[]).includes(v);

/**
 * T51 : la densité de la série (son instantané) se compte-t-elle sur chacun de ses emplacements
 * occupés ? Règle du cœur (`verifierDensiteSurEmplacement`) ; null si oui, sinon le refus.
 */
async function verifierContenants(tx: TransactionDb, serieId: string, fermeId: string, serie: Serie): Promise<Refus | null> {
  if (serie.parametres.densite.facon !== 'contenants') return null;
  const r = await tx.execute<{ sorte: unknown }>(
    sql`SELECT DISTINCT e.sorte FROM occupation o
        JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
        WHERE o.serie_id = ${serieId}::uuid AND o.ferme_id = ${fermeId}::uuid AND o.supprime_le IS NULL ORDER BY e.sorte`,
  );
  for (const { sorte } of r.rows) {
    if (!estSorte(sorte)) continue;
    const erreur = verifierDensiteSurEmplacement(serie.parametres, sorte);
    if (erreur !== null) return refusDuCoeur(erreur, fermeId);
  }
  return null;
}

/**
 * Fin de lot (décision 1 du chef) : chaque occupation active d'une série touchée garde les dates
 * de sa série (de la mise en place à la fin de récolte, `validerOccupation` du cœur), et une série
 * supprimée n'a plus d'occupation active. null si tout est cohérent, sinon l'index de l'écriture
 * à qui le refus revient (la dernière qui a touché la série) et le refus.
 */
export async function verifierFinDeLot(
  tx: TransactionDb,
  touchees: SeriesTouchees,
  fermes: ReadonlySet<string>,
): Promise<{ readonly index: number; readonly refus: Refus } | null> {
  for (const [serieId, index] of [...touchees.series.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const r = await tx.execute<{ l: Ligne }>(
      sql`SELECT to_jsonb(s) AS l FROM serie s WHERE s.id = ${serieId}::uuid AND s.ferme_id = ANY(${sql.param([...fermes])}::uuid[])`,
    );
    const ligne = r.rows[0]?.l;
    if (ligne === undefined) return { index, refus: invalide('série introuvable', null) };
    const fermeId = String(ligne.ferme_id);
    const serie = validerSerie(ligne);
    if (!serie.ok) return { index, refus: { ...invalide(PRECISION_SERIE_ILLISIBLE, fermeId), detail: detailDuCoeur(serie.erreur) } };
    const occupations = await tx.execute<{ l: Ligne }>(
      // Décision 3 : seulement les occupations de la ferme de la série.
      sql`SELECT to_jsonb(o) AS l FROM occupation o
          WHERE o.serie_id = ${serieId}::uuid AND o.ferme_id = ${fermeId}::uuid AND o.supprime_le IS NULL ORDER BY o.id`,
    );
    if (occupations.rows.length > 0 && serie.valeur.supprimeLe !== null) {
      return { index, refus: invalide('la série est supprimée mais occupe encore un emplacement', fermeId) };
    }
    if (serie.valeur.supprimeLe === null && STATUTS_ACTIFS.has(serie.valeur.statut)) {
      // T10s (relecture) : une série prévue ou en cours n'occupe que des emplacements actifs de sa ferme.
      const r = await tx.execute<{ inactif: boolean }>(
        sql`SELECT EXISTS (
              SELECT 1 FROM occupation o
              LEFT JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
              WHERE o.serie_id = ${serieId}::uuid AND o.ferme_id = ${fermeId}::uuid AND o.supprime_le IS NULL
                AND (e.id IS NULL OR e.supprime_le IS NOT NULL)
            ) AS inactif`,
      );
      if (r.rows[0]?.inactif === true) return { index, refus: invalide('la série occupe un emplacement supprimé', fermeId) };
    }
    if (serie.valeur.supprimeLe === null && occupations.rows.length > 0) {
      // T51 : une série comptée en contenants (trous par pain) n'occupe que des gouttières.
      const refus = await verifierContenants(tx, serieId, fermeId, serie.valeur);
      if (refus !== null) return { index, refus };
    }
    for (const o of occupations.rows) {
      const lecture = validerOccupation(o.l, serie.valeur);
      if (!lecture.ok) {
        const refus = { ...invalide("l'occupation d'un emplacement ne suit plus les dates de sa série", fermeId), detail: detailDuCoeur(lecture.erreur) };
        return { index, refus };
      }
    }
  }
  return (await verifierPlantationsFinDeLot(tx, touchees, fermes)) ?? verifierPositionsFinDeLot(tx, touchees.positions);
}

/**
 * T142 — de même pour chaque plantation touchée : ses occupations actives commencent avec elle, sont
 * sur des emplacements actifs tant qu'elle est en place, finissent avec son arrachage ; supprimée,
 * elle n'en a plus.
 */
async function verifierPlantationsFinDeLot(tx: TransactionDb, touchees: SeriesTouchees, fermes: ReadonlySet<string>): Promise<{ readonly index: number; readonly refus: Refus } | null> {
  for (const [plantationId, index] of [...touchees.plantations.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const r = await tx.execute<{ l: Ligne }>(
      sql`SELECT to_jsonb(p) AS l FROM plantation p WHERE p.id = ${plantationId}::uuid AND p.ferme_id = ANY(${sql.param([...fermes])}::uuid[])`,
    );
    const ligne = r.rows[0]?.l;
    if (ligne === undefined) return { index, refus: invalide('plantation introuvable', null) };
    const fermeId = String(ligne.ferme_id);
    const plantation = validerPlantation(ligne);
    if (!plantation.ok) return { index, refus: { ...invalide(PRECISION_PLANTATION_ILLISIBLE, fermeId), detail: detailDuCoeur(plantation.erreur) } };
    const occupations = await tx.execute<{ l: Ligne; inactif: boolean }>(
      sql`SELECT to_jsonb(o) AS l, (e.id IS NULL OR e.supprime_le IS NOT NULL) AS inactif FROM occupation o
          LEFT JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id
          WHERE o.plantation_id = ${plantationId}::uuid AND o.ferme_id = ${fermeId}::uuid AND o.supprime_le IS NULL ORDER BY o.id`,
    );
    const separee = touchees.separees.get(plantationId);
    if (separee !== undefined && (plantation.valeur.supprimeLe !== null || occupations.rows.length === 0)) {
      return { index: separee, refus: invalide('arracher une partie laisse au moins une planche à la plantation ; sinon, elle s’arrache en entier', fermeId) };
    }
    if (occupations.rows.length > 0 && plantation.valeur.supprimeLe !== null) {
      return { index, refus: invalide('la plantation est supprimée mais occupe encore un emplacement', fermeId) };
    }
    // T178 : jugée sur l'état que laisse tout le lot : voisine supprimée avec elle, récolte annulée, ordre des écritures.
    const aJuger = touchees.recoltesAJuger.get(plantationId);
    if (aJuger !== undefined) {
      const siennes = [...touchees.occupationsAvant.values()].filter((o) => o !== null).filter((o) => o.plantation_id === plantationId && o.supprime_le == null);
      const perdue = await recoltePerdue(tx, siennes, fermeId);
      if (perdue !== null) return { index: aJuger.index, refus: invalide(recolteSansCulture(perdue, aJuger.geste), fermeId) };
    }
    const retiree = touchees.planchesRetirees.get(plantationId);
    if (retiree !== undefined && plantation.valeur.supprimeLe === null) {
      return { index: retiree, refus: invalide('une planche ne se retire pas d’une plantation : elle s’arrache, ou la plantation s’annule en entier', fermeId) };
    }
    if (occupations.rows.length === 0 && plantation.valeur.supprimeLe === null) return { index, refus: invalide('la plantation n’a aucune planche', fermeId) };
    for (const o of occupations.rows) {
      if (o.inactif && plantation.valeur.dateArrachage === null) return { index, refus: invalide('la plantation occupe un emplacement supprimé', fermeId) };
      const lecture = validerOccupationDePlantation(o.l, plantation.valeur);
      if (!lecture.ok) {
        return { index, refus: { ...invalide("l'occupation d'un emplacement ne suit plus les dates de sa plantation", fermeId), detail: detailDuCoeur(lecture.erreur) } };
      }
    }
  }
  return null;
}

export { estTableSerie };
