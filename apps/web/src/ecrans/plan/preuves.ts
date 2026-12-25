/**
 * T174 — ce qui prouve qu'une série a été plantée. Une seule règle, pour la liste des cultures finies, « Arraché ? »,
 * « Jamais plantée » (revérifiée dans la transaction) et le signalement d'une culture retirée à tort.
 *
 * Preuve : une saisie en vigueur, rattachée à CETTE série, dans SA ferme : mise en place, récolte, arrachage, traitement,
 * irrigation ou apport d'engrais. Pas la pépinière, ni un travail du sol, un amendement, une couverture ou un entretien,
 * qui se font aussi avant de planter ; ni ce qui est noté sur la planche sans dire la culture.
 */
import { enVigueurDesTraitements } from '@planif/core';

type Lire = <T>(sql: string, parametres?: readonly unknown[]) => Promise<T[]>;

interface LignePreuve {
  readonly id: string;
  readonly serieId: string;
  readonly type: string;
  /** L'étape d'un réalisé, la catégorie d'une intervention. */
  readonly precision: string | null;
  readonly horodatage: string;
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
}

function prouve({ type, precision }: LignePreuve): boolean {
  if (type === 'realise') return precision !== null && precision !== 'semis_pepiniere';
  return type !== 'intervention' || precision === 'fertilisation';
}

/** Parmi ces séries, celles que leur journal dit plantées. Par l'index `serie`, jamais tout le journal. */
export async function seriesPlantees(lire: Lire, fermeId: string, serieIds: readonly string[]): Promise<ReadonlySet<string>> {
  if (serieIds.length === 0) return new Set();
  // Interventions de toutes catégories : une correction peut en changer, la chaîne se juge entière.
  const lignes = await lire<LignePreuve>(
    `SELECT e.id, e.serie_id AS serieId, e.type, CASE WHEN json_valid(e.detail) THEN coalesce(json_extract(e.detail, '$.etape'), json_extract(e.detail, '$.categorie')) END AS "precision",
       e.horodatage, e.remplace_sorte AS remplaceSorte, e.remplace_evenement_id AS remplaceEvenementId
     FROM evenement e WHERE e.serie_id IN (SELECT value FROM json_each(?)) AND e.ferme_id = ? AND e.type IN ('realise', 'recolte', 'traitement', 'irrigation', 'intervention')`,
    [JSON.stringify(serieIds), fermeId],
  );
  return new Set(enVigueurDesTraitements(lignes).flatMap((l) => (prouve(l) ? [l.serieId] : [])));
}
