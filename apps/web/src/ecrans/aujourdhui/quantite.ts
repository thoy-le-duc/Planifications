/**
 * T162 — de quoi juger une quantité récoltée : lu à l'ouverture du pavé (ou à la proposition d'une
 * dictée), pour la seule culture concernée. La règle et la question sont celles du cœur.
 */
import { questionQuantite, quantiteEtonnante, rendementPerenne, type QuantiteNotee, type RecolteConnue, type ReferenceQuantite, type RendementAttendu, type UniteRecolte } from '@planif/core';
import type { LigneOutil } from '@planif/core/outils';
import { cultureDesPlanches } from '@planif/core/perenne-de-recolte';
import type { PorteDonnees } from '@planif/sync';
import { DANS, enVigueur, listeJson, listeTextes, type CultureRecoltee } from './calculs.ts';

export interface QuestionPosee {
  readonly question: string;
  readonly detail: string;
}

/** La question que pose cette quantité, ou null. `enPlus` : déjà dites, pas encore écrites. */
export type Juger = (quantite: number, unite: UniteRecolte, enPlus?: readonly QuantiteNotee[]) => QuestionPosee | null;

type Ligne = Readonly<Record<string, string | number | null>>;
type Lire = (sql: string, parametres: readonly unknown[]) => Promise<Ligne[]>;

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

/** Récoltes d'un critère indexé (série, campagne), corrections et annulations comprises. */
const sqlRecoltes = (ou: string) => `SELECT e.id, e.date, e.horodatage, e.remplace_sorte, e.remplace_evenement_id, e.campagne_id, e.emplacement_ids,
    CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.quantite') END AS quantite,
    CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.unite') END AS unite
  FROM evenement e WHERE ${ou} AND e.type = 'recolte'`;

function enVigueurDe(lignes: readonly Ligne[]) {
  return enVigueur(
    lignes.map((l) => ({
      id: texte(l.id),
      horodatage: texte(l.horodatage),
      remplaceSorte: l.remplace_sorte === 'correction' || l.remplace_sorte === 'annulation' ? (l.remplace_sorte) : null,
      remplaceEvenementId: texteOuNul(l.remplace_evenement_id),
      l,
    })),
  ).map((x) => x.l);
}

const connue = (l: Ligne, dansLeTotal: boolean): RecolteConnue[] => {
  const quantite = nombreOuNul(l.quantite);
  return quantite === null || typeof l.unite !== 'string' ? [] : [{ quantite, unite: l.unite as UniteRecolte, dansLeTotal }];
};

/**
 * Les mètres occupés, jamais plus que la longueur de la série : déplacée en cours de culture, elle
 * garde son ancienne occupation à côté de la nouvelle.
 */
const metresOccupes = (occupes: number | null, serie: number | null): number | null => (occupes === null ? serie : serie === null ? occupes : Math.min(occupes, serie));

async function referenceSerie(lire: Lire, fermeId: string, serieId: string): Promise<ReferenceQuantite> {
  const [[s], [o], recoltes] = await Promise.all([
    lire('SELECT parametres, longueur_m, nombre_plants FROM serie WHERE id = ? AND ferme_id = ?', [serieId, fermeId]),
    lire('SELECT sum(longueur_m) AS metres FROM occupation WHERE ferme_id = ? AND serie_id = ? AND supprime_le IS NULL', [fermeId, serieId]),
    lire(sqlRecoltes('e.serie_id = ? AND e.ferme_id = ?'), [serieId, fermeId]),
  ]);
  const parametres = json(s?.parametres) as { rendementAttendu?: RendementAttendu | null } | null;
  return {
    rendement: parametres?.rendementAttendu ?? null,
    metres: metresOccupes(nombreOuNul(o?.metres), nombreOuNul(s?.longueur_m)),
    plants: nombreOuNul(s?.nombre_plants),
    recoltes: enVigueurDe(recoltes).flatMap((l) => connue(l, true)),
  };
}

/**
 * La plantation entière : ses campagnes, et les récoltes notées sur ses seules planches (pérenne
 * sans campagne). Total : la campagne visée, sinon l'année civile. Espèce ambiguë : null.
 */
async function referencePerenne(lire: Lire, fermeId: string, culture: CultureRecoltee, date: string): Promise<ReferenceQuantite | null> {
  const campagneId = culture.cible?.sorte === 'campagne' ? culture.cible.campagneId : null;
  const [p] = await lire(
    campagneId === null
      ? 'SELECT id, variete_id, nombre_plants, date_plantation FROM plantation WHERE id = ? AND ferme_id = ?'
      : 'SELECT p.id, p.variete_id, p.nombre_plants, p.date_plantation FROM campagne c JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = c.ferme_id WHERE c.id = ? AND c.ferme_id = ?',
    [campagneId ?? culture.cibleId, fermeId],
  );
  if (p === undefined) return null;
  const plantation = texte(p.id);
  const [campagnes, sesPlanches, itineraires] = await Promise.all([
    lire('SELECT id FROM campagne WHERE ferme_id = ? AND plantation_id = ?', [fermeId, plantation]),
    lire('SELECT emplacement_id FROM occupation WHERE ferme_id = ? AND serie_id IS NULL AND plantation_id = ? AND supprime_le IS NULL', [fermeId, plantation]),
    lire('SELECT ferme_id, variete_id, parametres FROM itineraire WHERE espece_id = ? AND (ferme_id = ? OR ferme_id IS NULL) AND supprime_le IS NULL', [culture.especeId, fermeId]),
  ]);
  const planches = new Set(sesPlanches.map((o) => texte(o.emplacement_id)));
  const occupations: LigneOutil[] = await lire(
    `SELECT o.plantation_id, o.emplacement_id, o.prevu_du, o.prevu_au, o.reel_du, o.reel_au, p.espece_id, p.variete_id
    FROM occupation o JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id
    WHERE o.emplacement_id IN (${DANS}) AND +o.ferme_id = ? AND o.supprime_le IS NULL`,
    [listeJson(planches), fermeId],
  );
  const deLEspece = (jour: string, ou: readonly string[]) => cultureDesPlanches(jour, ou, occupations)?.especeId === culture.especeId;
  // La saisie elle-même : sans campagne, ses planches doivent dire l'espèce.
  if (campagneId === null && !deLEspece(date, culture.emplacements.map((e) => e.id))) return null;
  const [desCampagnes, sansCampagne] = await Promise.all([
    campagnes.length === 0 ? [] : lire(sqlRecoltes(`e.campagne_id IN (${DANS}) AND +e.ferme_id = ?`), [listeJson(campagnes.map((c) => texte(c.id))), fermeId]),
    // Index de la série (sans série, ferme, type, date depuis la plantation), puis ses seules planches.
    lire(
      sqlRecoltes(`e.serie_id IS NULL AND e.ferme_id = ? AND e.date >= ? AND e.campagne_id IS NULL
        AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(e.emplacement_ids) THEN e.emplacement_ids END) WHERE value IN (${DANS}))`),
      [fermeId, texte(p.date_plantation), listeJson(planches)],
    ),
  ]);
  const surElle = sansCampagne.filter((l) => {
    const ou = listeTextes(l.emplacement_ids);
    return ou.length > 0 && ou.every((x) => planches.has(x)) && deLEspece(texte(l.date), ou);
  });
  const annee = date.slice(0, 4);
  return {
    rendement: rendementPerenne(itineraires.map((i) => ({ deLaFerme: i.ferme_id !== null, varieteId: texteOuNul(i.variete_id), parametres: json(i.parametres) })), texteOuNul(p.variete_id)),
    metres: null,
    plants: nombreOuNul(p.nombre_plants),
    recoltes: enVigueurDe([...desCampagnes, ...surElle]).flatMap((l) => connue(l, campagneId === null ? texte(l.date).startsWith(annee) : l.campagne_id === campagneId)),
  };
}

/** Pour une récolte de `culture` le `date`. Rien de lisible : ne pose jamais de question. */
export async function lireQuantite(porte: PorteDonnees, fermeId: string, culture: CultureRecoltee, date: string): Promise<Juger> {
  const lire: Lire = (sql, parametres) => porte.lire<Ligne>(sql, parametres);
  const ref = culture.cible?.sorte === 'serie' ? await referenceSerie(lire, fermeId, culture.cible.serieId) : await referencePerenne(lire, fermeId, culture, date);
  return (quantite, unite, enPlus) => {
    if (ref === null) return null;
    const e = quantiteEtonnante({ quantite, unite }, ref, enPlus);
    return e === null ? null : questionQuantite({ quantite, unite }, culture.espece, ref, e);
  };
}
