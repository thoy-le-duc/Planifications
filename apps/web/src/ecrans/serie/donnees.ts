/**
 * Lectures du formulaire d'une série (T12), toutes par la porte : la bibliothèque de la ferme
 * (et la commune, ferme_id nul), le parcellaire, les occupations et l'assolement passé pour les
 * conflits et la rotation, la série modifiée et son historique (lignes `modification` écrites
 * par le serveur).
 */
import { occupationsReelles, serieClose, type DateCalendaire, type Emplacement, type HierarchieParcellaire, type Id, type Instant, type OccupationHistorique, type TypeAbri } from '@planif/core';
import { especesSansDoublon } from '@planif/core/plantation';
import type { PorteDonnees } from '@planif/sync';
import { cleHorodatageSql } from '@planif/sync/fait-unique';
import { instantHorodatage } from '@planif/sync/horodatage';
import type { EtatSerie } from '../../donnees/etat-serie.ts';
import { versEmplacement, versOccupation } from '../plan/calculs.ts';
import { comparerNoms, libelleCulture, versAssolement, type Bibliotheque, type FamilleLue, type OccupationLue, type PlancheLue, type VarieteLue } from './calculs.ts';

export type LigneLocale = Readonly<Record<string, string | number | null>>;

const texte = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const texteOuNul = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const nombreOuNul = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Tables lues par la bibliothèque (le formulaire ne les surveille pas : il se lit à l'ouverture). */
const SQL = {
  famille: 'SELECT id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans FROM famille WHERE (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL',
  espece:
    'SELECT id, ferme_id, nom, famille_id, perenne, delai_retour_minimal_ans, delai_retour_conseille_ans FROM espece WHERE (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL',
  variete: 'SELECT id, espece_id, nom, poids_mille_graines_g, taux_germination FROM variete WHERE (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL',
  itineraire: 'SELECT id, ferme_id, espece_id, variete_id, nom, parametres FROM itineraire WHERE (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL',
  zone: 'SELECT id, nom, zone_parente_id, type_abri FROM zone WHERE ferme_id = ? AND supprime_le IS NULL',
  emplacement: 'SELECT * FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL',
  saison: 'SELECT id, nom, debut, fin FROM saison WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY debut, id',
  occupation: `SELECT o.*, COALESCE(s.espece_id, p.espece_id) AS espece_id_occupant, COALESCE(s.variete_id, p.variete_id) AS variete_id_occupant, p.precision_date, s.statut AS statut_serie
    FROM occupation o
    LEFT JOIN serie s ON s.id = o.serie_id
    LEFT JOIN plantation p ON p.id = o.plantation_id
    WHERE o.ferme_id = ? AND o.supprime_le IS NULL`,
  assolement: 'SELECT * FROM assolement WHERE ferme_id = ? AND supprime_le IS NULL',
} as const;

function delais(l: LigneLocale): { readonly minimalAns: number; readonly conseilleAns: number } | null {
  const min = nombreOuNul(l.delai_retour_minimal_ans);
  const cons = nombreOuNul(l.delai_retour_conseille_ans);
  return min === null || cons === null ? null : { minimalAns: min, conseilleAns: cons };
}

function remplaces(v: unknown): Id<'Emplacement'>[] {
  if (typeof v !== 'string') return [];
  try {
    const r = JSON.parse(v) as unknown;
    return Array.isArray(r) ? r.filter((x): x is Id<'Emplacement'> => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const versVariete = (v: LigneLocale): VarieteLue => ({
  id: texte(v.id),
  especeId: texte(v.espece_id),
  nom: texte(v.nom),
  pmgG: nombreOuNul(v.poids_mille_graines_g),
  germination: nombreOuNul(v.taux_germination),
});

/**
 * Variété d'une série, même supprimée de la bibliothèque depuis (T12b, N2) : la série la garde,
 * le formulaire l'affiche et compte sa germination. null si la série n'a pas de variété.
 */
export async function lireVarieteDeSerie(porte: PorteDonnees, serieId: string): Promise<VarieteLue | null> {
  const l = await porte.lire<LigneLocale>(
    'SELECT v.id, v.espece_id, v.nom, v.poids_mille_graines_g, v.taux_germination FROM variete v JOIN serie s ON s.variete_id = v.id WHERE s.id = ?',
    [serieId],
  );
  const v = l[0];
  return v === undefined ? null : versVariete(v);
}

const TYPES_ABRI: readonly TypeAbri[] = ['plein_champ', 'tunnel', 'serre', 'hors_sol'];

/** Type d'abri lu ; valeur inconnue : absent (le moteur la traite comme de la pleine terre). */
function typeAbri(v: unknown): { readonly typeAbri?: TypeAbri } {
  const connu = TYPES_ABRI.find((t) => t === v);
  return connu === undefined ? {} : { typeAbri: connu };
}

/** Planche ou gouttière (T51) proposée : active aujourd'hui ou plus tard (le formulaire choisit la sorte selon l'itinéraire). */
const proposee = (l: LigneLocale, aujourdhui: string): boolean => (l.sorte === 'planche' || l.sorte === 'gouttiere' || l.sorte === 'rang') && (l.actif_au === null || texte(l.actif_au) > aujourdhui);

/** Toute la bibliothèque du formulaire, lue en une fois (requêtes en parallèle). */
export async function lireBibliotheque(porte: PorteDonnees, fermeId: string, aujourdhui: string): Promise<Bibliotheque> {
  const lire = (sql: string) => porte.lire<LigneLocale>(sql, [fermeId]);
  const [familles, especes, varietes, itineraires, zones, emplacements, saisons, occupations, assolements] = await Promise.all([
    lire(SQL.famille),
    lire(SQL.espece),
    lire(SQL.variete),
    lire(SQL.itineraire),
    lire(SQL.zone),
    lire(SQL.emplacement),
    lire(SQL.saison),
    lire(SQL.occupation),
    lire(SQL.assolement),
  ]);

  const parFamille = new Map<string, FamilleLue>();
  for (const f of familles) {
    const d = delais(f);
    parFamille.set(texte(f.id), { id: texte(f.id), nom: texte(f.nom), minimalAns: d?.minimalAns ?? 0, conseilleAns: d?.conseilleAns ?? 0 });
  }
  const especesLues = especes.map((e) => ({ id: texte(e.id), nom: texte(e.nom), familleId: texte(e.famille_id), delais: delais(e), perenne: e.perenne === 1, deLaFerme: e.ferme_id !== null }));
  const especesParId = new Map(especesLues.map((e) => [e.id, e]));
  const varietesLues = varietes.filter((v) => especesParId.has(texte(v.espece_id))).map(versVariete);
  const varietesParId = new Map(varietesLues.map((v) => [v.id, v]));
  const nomsZones = new Map(zones.map((z) => [texte(z.id), texte(z.nom)]));

  const parEmplacement = new Map<string, Emplacement>();
  const planches: PlancheLue[] = [];
  const rangs: PlancheLue[] = [];
  for (const l of emplacements) {
    const e = versEmplacement(l);
    parEmplacement.set(e.id, e);
    // T51 : planches et gouttières (une gouttière se remplit par pains) ; les rangs à part (T142).
    (e.sorte === 'rang' ? rangs : planches).push({
      id: e.id,
      code: e.code,
      sorte: e.sorte,
      nombrePains: e.sorte === 'gouttiere' ? e.nombrePains : null,
      zoneId: e.zoneId,
      nomZone: nomsZones.get(e.zoneId) ?? '',
      longueurM: e.longueurM,
      proposee: proposee(l, aujourdhui),
      emplacement: e,
    });
  }
  for (const l of [planches, rangs]) l.sort((a, b) => comparerNoms(a.code, b.code) || (a.id < b.id ? -1 : 1));

  const occupationsPar = new Map<string, OccupationLue[]>();
  const historique: OccupationHistorique[] = [];
  const placees = occupations.flatMap((l) => {
    const emplacement = parEmplacement.get(texte(l.emplacement_id));
    return emplacement === undefined ? [] : [{ l, emplacement }];
  });
  // T157 : plantées et arrachées quand leurs dates réelles le disent ; les conflits, la place et la rotation en partent.
  const reelles = occupationsReelles({
    occupations: placees.map(({ l, emplacement }) => versOccupation(l, emplacement, l.precision_date === 'annee')),
    aujourdhui,
    closes: new Set(occupations.flatMap((l) => (serieClose(l.statut_serie) ? [texte(l.serie_id)] : []))),
    emplacements: parEmplacement.values(),
  });
  for (const [i, { l, emplacement }] of placees.entries()) {
    const occupation = reelles[i];
    if (occupation === undefined) continue;
    const especeId = texteOuNul(l.espece_id_occupant);
    const espece = especeId === null ? undefined : especesParId.get(especeId);
    const varieteId = texteOuNul(l.variete_id_occupant);
    const variete = varieteId === null ? undefined : varietesParId.get(varieteId);
    const libelle = espece === undefined ? (l.evenement_id === null ? 'Culture' : 'Couverture') : libelleCulture({ nomEspece: espece.nom, nomVariete: variete?.nom ?? null });
    const lue: OccupationLue = { occupation, serieId: texteOuNul(l.serie_id), libelle };
    const liste = occupationsPar.get(emplacement.id);
    if (liste === undefined) occupationsPar.set(emplacement.id, [lue]);
    else liste.push(lue);
    if (espece !== undefined) historique.push({ occupation, especeId: espece.id as Id<'Espece'>, familleId: espece.familleId as Id<'Famille'> });
  }

  const hierarchie: HierarchieParcellaire = {
    zones: zones.map((z) => ({ id: texte(z.id) as Id<'Zone'>, zoneParenteId: texteOuNul(z.zone_parente_id) as Id<'Zone'> | null, ...typeAbri(z.type_abri) })),
    emplacements: emplacements.map((l) => ({
      id: texte(l.id) as Id<'Emplacement'>,
      zoneId: texte(l.zone_id) as Id<'Zone'>,
      remplace: remplaces(l.remplace),
      sorte: parEmplacement.get(texte(l.id))?.sorte ?? 'planche',
    })),
  };
  const saisonsLues = saisons.map((s) => ({ id: texte(s.id), nom: texte(s.nom), debut: texte(s.debut), fin: texte(s.fin) }));

  return {
    // T142 : « Asperges » de la ferme passe devant « asperge » de la bibliothèque : une seule à l'écran.
    especes: especesSansDoublon(especesLues),
    varietes: varietesLues,
    familles: parFamille,
    itineraires: itineraires
      .filter((i) => especesParId.has(texte(i.espece_id)))
      .map((i) => ({ id: texte(i.id), especeId: texte(i.espece_id), varieteId: texteOuNul(i.variete_id), nom: texte(i.nom), commun: texteOuNul(i.ferme_id) === null, parametresTexte: texte(i.parametres) })),
    planches,
    rangs,
    zones: nomsZones,
    saisons: saisonsLues,
    occupationsPar,
    historique: {
      occupations: historique,
      assolements: assolements.flatMap((a) => {
        const lu = versAssolement(a);
        return lu === null ? [] : [lu];
      }),
      saisons: saisonsLues.map((s) => ({ id: s.id as Id<'Saison'>, fin: s.fin as DateCalendaire })),
    },
    hierarchie,
  };
}

// ── Série modifiée ───────────────────────────────────────────────────────────────────────────

export type { EtatSerie } from '../../donnees/etat-serie.ts';

export async function lireEtatSerie(porte: PorteDonnees, serieId: string): Promise<EtatSerie | null> {
  const [series, occupations] = await Promise.all([
    porte.lire<LigneLocale>('SELECT * FROM serie WHERE id = ?', [serieId]),
    porte.lire<LigneLocale>('SELECT * FROM occupation WHERE serie_id = ? ORDER BY id', [serieId]),
  ]);
  const serie = series[0];
  return serie === undefined ? null : { serie, occupations };
}

// ── Historique (lignes `modification`, écrites par le serveur) ───────────────────────────────

export type OperationModification = 'creation' | 'modification' | 'suppression';

export interface Modification {
  readonly id: string;
  readonly nomTable: string;
  readonly ligneId: string;
  readonly operation: OperationModification;
  /** Horodatage du serveur, en millisecondes. */
  readonly instant: Instant;
  readonly horodatage: string;
  readonly avant: Readonly<Record<string, unknown>> | null;
  readonly apres: Readonly<Record<string, unknown>> | null;
}

function jsonObjet(v: unknown): Readonly<Record<string, unknown>> | null {
  if (typeof v !== 'string') return null;
  try {
    const r = JSON.parse(v) as unknown;
    return typeof r === 'object' && r !== null && !Array.isArray(r) ? (r as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Instant d'un horodatage (Postgres ou navigateur), en ms, par la règle canonique de T13n
 * (`instantHorodatage`, arrondi à la ms comme SQLite). NaN si illisible : l'entrée n'est alors
 * pas annulable. 210 866 760 000 000 = 1970-01-01T00:00Z en jour julien (ms) : `instantHorodatage`
 * compte depuis -4713, les dates de l'écran depuis 1970.
 */
export const instantDe = (horodatage: string): number => (instantHorodatage(horodatage) || NaN) - 210_866_760_000_000;

export function versModification(l: Readonly<Record<string, unknown>>): Modification {
  const op = l.operation;
  const horodatage = texte(l.horodatage);
  return {
    id: texte(l.id),
    nomTable: texte(l.nom_table),
    ligneId: texte(l.ligne_id),
    operation: op === 'creation' || op === 'suppression' ? op : 'modification',
    instant: instantDe(horodatage),
    horodatage,
    avant: jsonObjet(l.avant),
    apres: jsonObjet(l.apres),
  };
}

/**
 * Une entrée s'annule si son horodatage se lit et si l'on sait vers quoi revenir : une création
 * (suppression douce), ou un `avant` lisible (objet JSON). Jamais de suppression faute de mieux.
 */
export const entreeAnnulable = (m: Modification): boolean => !Number.isNaN(m.instant) && (m.operation === 'creation' || m.avant !== null);

/** Ordre canonique (instant, id) des modifications (T13s, T13n) : jamais le texte de l'horodatage. */
const CLE_MODIFICATION = cleHorodatageSql('horodatage', 'id');

/** Historique de la série, le plus récent d'abord (requête surveillée par le formulaire). */
export const requeteHistorique = (serieId: string) => ({
  sql: `SELECT * FROM modification WHERE nom_table = 'Serie' AND ligne_id = ? AND supprime_le IS NULL ORDER BY ${CLE_MODIFICATION} DESC`,
  parametres: [serieId],
  tables: ['modification'],
  convertir: versModification,
});

/** Lignes `modification` des occupations de la série. */
export async function lireModificationsOccupations(porte: PorteDonnees, serieId: string): Promise<Modification[]> {
  const lignes = await porte.lire<Readonly<Record<string, unknown>>>(
    `SELECT * FROM modification WHERE nom_table = 'Occupation' AND supprime_le IS NULL
       AND ligne_id IN (SELECT id FROM occupation WHERE serie_id = ?)
     ORDER BY ${CLE_MODIFICATION}`,
    [serieId],
  );
  return lignes.map(versModification);
}
