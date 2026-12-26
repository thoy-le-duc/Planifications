/**
 * T174 — ce que les saisies d'une série disent de sa plantation. Une seule règle, pour la liste des cultures finies,
 * « Arraché ? », « Jamais plantée » (revérifiée dans la transaction) et le signalement d'une culture retirée à tort.
 *
 *   - PREUVE : une mise en place, une récolte ou un arrachage. Elle a été plantée ; la liste la coche d'avance.
 *   - INDICE : un traitement, une irrigation ou un engrais. Ils se notent aussi avant de planter (pépinière, préparation) :
 *     l'écran le dit, et pose la question ; aucune date de plantation ni d'arrachage ne s'écrit d'après lui.
 *
 * Seules comptent les saisies en vigueur, rattachées à CETTE série, dans SA ferme.
 */
import { enVigueurDesTraitements } from '@planif/core';
import { jourDit } from '../../ui/jour-dit.ts';

type Lire = <T>(sql: string, parametres?: readonly unknown[]) => Promise<T[]>;

interface LigneSaisie {
  readonly id: string;
  readonly serieId: string;
  readonly type: string;
  /** L'étape d'un réalisé, la catégorie d'une intervention. */
  readonly precision: string | null;
  readonly date: string;
  readonly emplacements: string | null;
  readonly horodatage: string;
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
}

/** Les saisies en vigueur de ces séries, par l'index `serie`, jamais tout le journal. Une chaîne se juge entière : le tri vient après. */
async function enVigueur(lire: Lire, fermeId: string, serieIds: readonly string[], types: readonly string[]): Promise<readonly LigneSaisie[]> {
  if (serieIds.length === 0) return [];
  return enVigueurDesTraitements(
    await lire<LigneSaisie>(
      `SELECT e.id, e.serie_id AS serieId, e.type, CASE WHEN json_valid(e.detail) THEN coalesce(json_extract(e.detail, '$.etape'), json_extract(e.detail, '$.categorie')) END AS "precision",
         e.date, e.emplacement_ids AS emplacements, e.horodatage, e.remplace_sorte AS remplaceSorte, e.remplace_evenement_id AS remplaceEvenementId
       FROM evenement e WHERE e.serie_id IN (SELECT value FROM json_each(?)) AND e.ferme_id = ? AND e.type IN (SELECT value FROM json_each(?))`,
      [JSON.stringify(serieIds), fermeId, JSON.stringify(types)],
    ),
  );
}

export interface PreuveDePlantation {
  /** « Plantation notée le ». */
  readonly quoi: string;
  readonly date: string;
  /** Les planches que les mises en place nomment. */
  readonly planches: readonly string[];
  /** Une mise en place n'en nomme aucune : elle vaut pour toute la série. De même sans mise en place notée. */
  readonly touteLaSerie: boolean;
}

const estPose = (l: LigneSaisie): boolean => l.type === 'realise' && (l.precision === 'plantation' || l.precision === 'semis_direct');
const QUOI: Readonly<Record<string, string>> = { plantation: 'Plantation notée', semis_direct: 'Semis noté', arrachage: 'Arrachage noté' };

function planchesDe(l: LigneSaisie): readonly string[] {
  try {
    const lues: unknown = JSON.parse(l.emplacements ?? '[]');
    return Array.isArray(lues) ? lues.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Parmi ces séries, celles qui ont été plantées, et la saisie qui le dit : la première mise en place, à défaut la première autre. */
export async function preuvesDePlantation(lire: Lire, fermeId: string, serieIds: readonly string[]): Promise<ReadonlyMap<string, PreuveDePlantation>> {
  const parSerie = new Map<string, LigneSaisie[]>();
  for (const l of await enVigueur(lire, fermeId, serieIds, ['realise', 'recolte'])) {
    if (l.type === 'realise' && (l.precision === null || l.precision === 'semis_pepiniere')) continue;
    parSerie.set(l.serieId, [...(parSerie.get(l.serieId) ?? []), l]);
  }
  const preuves = new Map<string, PreuveDePlantation>();
  for (const [serieId, lignes] of parSerie) {
    const poses = lignes.filter(estPose);
    const premiere = (poses.length > 0 ? poses : lignes).reduce((a, b) => (b.date < a.date ? b : a));
    preuves.set(serieId, { quoi: QUOI[premiere.precision ?? ''] ?? 'Récolte notée', date: premiere.date, planches: [...new Set(poses.flatMap(planchesDe))], touteLaSerie: poses.length === 0 || poses.some((l) => planchesDe(l).length === 0) });
  }
  return preuves;
}

/** Parmi ces séries, celles qui ont été plantées. */
export const seriesPlantees = async (lire: Lire, fermeId: string, serieIds: readonly string[]): Promise<ReadonlySet<string>> => new Set((await preuvesDePlantation(lire, fermeId, serieIds)).keys());

export interface IndiceDePlantation {
  /** « Un traitement est noté le 5 avril ». */
  readonly phrase: string;
}
const INDICES: Readonly<Record<string, string>> = { traitement: 'Un traitement est noté', irrigation: 'Une irrigation est notée', intervention: 'Un engrais est noté' };

/** L'indice le plus récent de chaque série qui en a un. */
export async function indicesDePlantation(lire: Lire, fermeId: string, aujourdhui: string, serieIds: readonly string[]): Promise<ReadonlyMap<string, IndiceDePlantation>> {
  const derniers = new Map<string, LigneSaisie>();
  for (const l of await enVigueur(lire, fermeId, serieIds, Object.keys(INDICES))) {
    if (l.type === 'intervention' && l.precision !== 'fertilisation') continue;
    const vu = derniers.get(l.serieId);
    if (vu === undefined || l.date > vu.date || (l.date === vu.date && l.id > vu.id)) derniers.set(l.serieId, l);
  }
  return new Map([...derniers].map(([id, l]) => [id, { phrase: `${INDICES[l.type] ?? ''} le ${jourDit(l.date, aujourdhui)}` }]));
}
