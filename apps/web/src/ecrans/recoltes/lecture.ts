/**
 * T168 — récolté sur prévu, lu de la base du téléphone : la fiche d'une série, et la liste d'une
 * saison. Le prévu vient de la règle du cœur (instantané de la série ; rendement par plant pour une
 * pérenne), le récolté des récoltes en vigueur, dans chaque unité à part. Toutes les lectures du
 * journal sont bornées : par série, par période, ou par remplacement.
 */
import { attenduDeSerie, metresDeSerie, recolteAttendue, recolteSurPrevu, rendementPerenne, type QuantiteRecolte } from '@planif/core';
import type { LigneOutil } from '@planif/core/outils';
import { cultureDesPlanches } from '@planif/core/perenne-de-recolte';
import type { PorteDonnees } from '@planif/sync';
import { enVigueurDe, referenceSerie, sqlRecoltes } from '../aujourdhui/quantite.ts';
import { DANS, listeJson, listeTextes } from '../aujourdhui/calculs.ts';

type Ligne = Readonly<Record<string, string | number | null>>;
type Lire = (sql: string, parametres: readonly unknown[]) => Promise<Ligne[]>;
const lecteur = (porte: PorteDonnees): Lire => (sql, parametres) => porte.lire<Ligne>(sql, parametres);

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');
const texteOuNul = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const nombreOuNul = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const json = (v: unknown): unknown => {
  try {
    return typeof v === 'string' ? (JSON.parse(v) as unknown) : null;
  } catch {
    return null;
  }
};

export interface RecolteSerie {
  readonly lignes: readonly string[];
  readonly sansRendement: boolean;
}

export async function lireRecolteSerie(porte: PorteDonnees, fermeId: string, serieId: string): Promise<RecolteSerie> {
  const ref = await referenceSerie(lecteur(porte), fermeId, serieId);
  const attendu = recolteAttendue(ref.rendement, ref.metres, ref.plants);
  return { lignes: recolteSurPrevu(ref.recoltes, attendu === null ? [] : [attendu]), sansRendement: attendu === null };
}

export interface BilanCulture {
  /** Identifiant de l'espèce. */
  readonly cle: string;
  readonly nom: string;
  readonly lignes: readonly string[];
  /** Séries ou plantations prévues sans rendement utilisable : pas comptées dans le prévu. */
  readonly sansRendement: number;
}

export interface BilanSaison {
  readonly cultures: readonly BilanCulture[];
  /** Récoltes dont la culture n'est pas sûre : pas comptées. */
  readonly douteuses: number;
}

export interface Periode {
  readonly debut: string;
  readonly fin: string;
}

/** Les récoltes de la période, avec tout ce qui les corrige ou les annule, même daté hors période. */
async function recoltesDeLaPeriode(lire: Lire, fermeId: string, { debut, fin }: Periode): Promise<Ligne[]> {
  const lignes = await lire(sqlRecoltes('e.ferme_id = ? AND e.date BETWEEN ? AND ?'), [fermeId, debut, fin]);
  const connues = new Map(lignes.map((l) => [texte(l.id), l]));
  let aSuivre = [...connues.values()].flatMap((l) => [texte(l.id), texte(l.remplace_evenement_id)]);
  while (aSuivre.length > 0) {
    const suites = await lire(sqlRecoltes(`e.remplace_evenement_id IN (${DANS}) AND +e.ferme_id = ?`), [listeJson(aSuivre), fermeId]);
    const neuves = suites.filter((l) => !connues.has(texte(l.id)));
    for (const l of neuves) connues.set(texte(l.id), l);
    aSuivre = neuves.map((l) => texte(l.id));
  }
  return enVigueurDe([...connues.values()]).filter((l) => debut <= texte(l.date) && texte(l.date) <= fin);
}

/** Les récoltes de la ferme dans leur culture (espèce), et le prévu de la saison. */
export async function lireRecoltesSaison(porte: PorteDonnees, fermeId: string, periode: Periode): Promise<BilanSaison> {
  const lire = lecteur(porte);
  const { debut, fin } = periode;
  const [recoltes, series, plantations] = await Promise.all([
    recoltesDeLaPeriode(lire, fermeId, periode),
    // Une série compte dans la saison où sa récolte commence.
    lire('SELECT id, espece_id, parametres, longueur_m, nombre_plants FROM serie WHERE ferme_id = ? AND supprime_le IS NULL AND prevu_debut_recolte BETWEEN ? AND ?', [fermeId, debut, fin]),
    lire('SELECT id, espece_id, variete_id, nombre_plants, date_plantation FROM plantation WHERE ferme_id = ? AND supprime_le IS NULL AND date_plantation <= ? AND (date_arrachage IS NULL OR date_arrachage >= ?)', [fermeId, fin, debut]),
  ]);
  const ids = (l: readonly Ligne[], colonne = 'id') => listeJson(l.map((x) => texte(x[colonne])));
  const autresSeries = recoltes.filter((l) => texteOuNul(l.serie_id) !== null && !series.some((s) => s.id === l.serie_id));
  const sansCible = recoltes.filter((l) => texteOuNul(l.serie_id) === null && texteOuNul(l.campagne_id) === null);
  const planches = listeJson(sansCible.flatMap((l) => listeTextes(l.emplacement_ids)));
  const especesPlantees = listeJson(plantations.map((p) => texte(p.espece_id)));
  const [occupes, desAutres, campagnes, occupations, itineraires] = await Promise.all([
    lire(`SELECT serie_id, sum(longueur_m) AS metres FROM occupation WHERE ferme_id = ? AND serie_id IN (${DANS}) AND supprime_le IS NULL GROUP BY serie_id`, [fermeId, ids(series)]),
    lire(`SELECT id, espece_id FROM serie WHERE id IN (${DANS}) AND +ferme_id = ?`, [ids(autresSeries, 'serie_id'), fermeId]),
    lire(`SELECT c.id, p.espece_id FROM campagne c JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = c.ferme_id WHERE c.id IN (${DANS}) AND +c.ferme_id = ?`, [ids(recoltes, 'campagne_id'), fermeId]),
    sansCible.length === 0
      ? []
      : lire(
          `SELECT o.plantation_id, o.emplacement_id, o.prevu_du, o.prevu_au, o.reel_du, o.reel_au, p.espece_id, p.variete_id
          FROM occupation o JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id
          WHERE o.emplacement_id IN (${DANS}) AND +o.ferme_id = ? AND o.supprime_le IS NULL`,
          [planches, fermeId],
        ),
    lire(`SELECT ferme_id, espece_id, variete_id, parametres FROM itineraire WHERE espece_id IN (${DANS}) AND (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL`, [especesPlantees, fermeId]),
  ]);

  const especeDeSerie = new Map([...series, ...desAutres].map((s) => [texte(s.id), texte(s.espece_id)]));
  const especeDeCampagne = new Map(campagnes.map((c) => [texte(c.id), texte(c.espece_id)]));
  const parCulture = new Map<string, { recoltes: QuantiteRecolte[]; prevus: QuantiteRecolte[]; sansRendement: number }>();
  const de = (espece: string) => {
    const c = parCulture.get(espece) ?? { recoltes: [], prevus: [], sansRendement: 0 };
    parCulture.set(espece, c);
    return c;
  };
  const prevoir = (espece: string, attendu: QuantiteRecolte | null) => {
    if (attendu === null) de(espece).sansRendement++;
    else de(espece).prevus.push(attendu);
  };

  const metres = new Map(occupes.map((o) => [texte(o.serie_id), nombreOuNul(o.metres)]));
  for (const s of series) {
    const ref = { parametres: json(s.parametres), metres: metresDeSerie(metres.get(texte(s.id)) ?? null, nombreOuNul(s.longueur_m)), nombrePlants: nombreOuNul(s.nombre_plants) };
    prevoir(texte(s.espece_id), attenduDeSerie(ref).attendu);
  }
  // Pérennes : rendement par plant et par an.
  for (const p of plantations) {
    const siens = itineraires.filter((i) => i.espece_id === p.espece_id).map((i) => ({ deLaFerme: i.ferme_id !== null, varieteId: texteOuNul(i.variete_id), parametres: json(i.parametres) }));
    if (anneesAvantRecolte(siens) > Number(fin.slice(0, 4)) - Number(texte(p.date_plantation).slice(0, 4))) continue;
    prevoir(texte(p.espece_id), recolteAttendue(rendementPerenne(siens, texteOuNul(p.variete_id)), null, nombreOuNul(p.nombre_plants)));
  }

  let douteuses = 0;
  for (const l of recoltes) {
    const serie = texteOuNul(l.serie_id);
    const campagne = texteOuNul(l.campagne_id);
    const espece =
      serie !== null
        ? especeDeSerie.get(serie)
        : campagne !== null
          ? especeDeCampagne.get(campagne)
          : cultureDesPlanches(texte(l.date), listeTextes(l.emplacement_ids), occupations as LigneOutil[])?.especeId;
    const quantite = nombreOuNul(l.quantite);
    if (espece === undefined || espece === '' || quantite === null) douteuses++;
    else de(espece).recoltes.push({ quantite, unite: texte(l.unite) as QuantiteRecolte['unite'] });
  }

  const noms = await lire(`SELECT id, nom FROM espece WHERE id IN (${DANS})`, [listeJson(parCulture.keys())]);
  const nom = new Map(noms.map((e) => [texte(e.id), texte(e.nom)]));
  return {
    cultures: [...parCulture]
      .map(([cle, c]) => ({ cle, nom: nom.get(cle) ?? 'Culture inconnue', lignes: recolteSurPrevu(c.recoltes, c.prevus), sansRendement: c.sansRendement }))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
    douteuses,
  };
}

/** Années avant la première récolte, quand un itinéraire de la pérenne le dit ; sinon 0. */
function anneesAvantRecolte(itineraires: readonly { readonly parametres: unknown }[]): number {
  return itineraires.reduce((max, i) => {
    const annees = (i.parametres as { perenne?: { anneesAvantPremiereRecolte?: unknown } | null } | null)?.perenne?.anneesAvantPremiereRecolte;
    return typeof annees === 'number' && annees > max ? annees : max;
  }, 0);
}
