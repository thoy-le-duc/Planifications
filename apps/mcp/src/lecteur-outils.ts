/**
 * T143 — les lignes que lisent les outils communs (@planif/core/outils), dans Postgres : le pendant de
 * apps/web/src/ecrans/dicter/repondre.ts, mêmes colonnes, mêmes valeurs (dates et JSON en texte). Chaque
 * requête et chaque jointure filtre sur la ferme de la session ($1), dans une transaction READ ONLY.
 */
import type { LecteurOutils, LigneOutil } from '@planif/core/outils';
import type { Client } from './lectures.ts';

const DE_LA_FERME = (alias: string) => `(${alias}.ferme_id = $1 OR ${alias}.ferme_id IS NULL)`;
const JOINTURE_CULTURE = `LEFT JOIN serie s ON s.id = e.serie_id AND s.ferme_id = $1
  LEFT JOIN campagne c ON c.id = e.campagne_id AND c.ferme_id = $1
  LEFT JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = $1`;
const CULTURE = `COALESCE(s.espece_id, p.espece_id)::text AS espece_id, COALESCE(s.variete_id, p.variete_id)::text AS variete_id`;
/** Instants en ISO à la milliseconde, comme la synchro les donne au téléphone. */
const INSTANT = `to_char(e.horodatage AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS horodatage`;
const MAILLON = `e.id::text AS id, e.date::text AS date, ${INSTANT}, e.remplace_sorte, e.remplace_evenement_id::text AS remplace_evenement_id,
  e.serie_id::text AS serie_id, e.campagne_id::text AS campagne_id, to_json(e.emplacement_ids)::text AS emplacement_ids`;
const EN_VIGUEUR = `FROM evenements_en_vigueur e WHERE e.ferme_id = $1`;

export function lecteurPostgres(c: Client, fermeId: string, aujourdhui: string): LecteurOutils {
  const lire = async (sql: string, parametres: readonly unknown[] = []): Promise<readonly LigneOutil[]> => (await c.query<Record<string, string | number | null>>(sql, [fermeId, ...parametres])).rows;
  const especes = () => lire(`SELECT x.id::text AS id, x.nom FROM espece x WHERE ${DE_LA_FERME('x')} ORDER BY x.ferme_id IS NULL, x.nom COLLATE "C", x.id`);
  const varietes = () => lire(`SELECT x.id::text AS id, x.espece_id::text AS espece_id, x.nom FROM variete x WHERE ${DE_LA_FERME('x')} ORDER BY x.ferme_id IS NULL, x.nom COLLATE "C", x.id`);
  return {
    // Une connexion : une requête après l'autre.
    async plan() {
      return {
        zones: await lire(`SELECT id::text AS id, nom, zone_parente_id::text AS zone_parente_id FROM zone WHERE ferme_id = $1 AND supprime_le IS NULL`),
        emplacements: await lire(
          `SELECT id::text AS id, zone_id::text AS zone_id, code, sorte, longueur_m::float8 AS longueur_m, nombre_pains::float8 AS nombre_pains, actif_du::text AS actif_du, actif_au::text AS actif_au
             FROM emplacement WHERE ferme_id = $1 AND supprime_le IS NULL`,
        ),
        especes: await especes(),
        varietes: await varietes(),
      };
    },
    occupations: ({ emplacementIds, du, au }) =>
      lire(
        `SELECT e.id::text AS id, e.emplacement_id::text AS emplacement_id, e.serie_id::text AS serie_id, e.plantation_id::text AS plantation_id, e.evenement_id::text AS evenement_id,
                e.longueur_m::float8 AS longueur_m, e.nombre_places::float8 AS nombre_places, e.position_m::float8 AS position_m,
                e.prevu_du::text AS prevu_du, e.prevu_au::text AS prevu_au, e.reel_du::text AS reel_du, e.reel_au::text AS reel_au, ${CULTURE}, p.precision_date, s.statut AS statut_serie
           FROM occupation e
           LEFT JOIN serie s ON s.id = e.serie_id AND s.ferme_id = $1
           LEFT JOIN plantation p ON p.id = e.plantation_id AND p.ferme_id = $1
          WHERE e.ferme_id = $1 AND e.supprime_le IS NULL AND ($2::uuid[] IS NULL OR e.emplacement_id = ANY ($2::uuid[]))
            AND (e.prevu_au > $3::date OR e.reel_au > $3::date) AND (e.prevu_du <= $4::date OR e.reel_du <= $4::date)
          ORDER BY e.prevu_du, e.id`,
        [emplacementIds, du, au ?? '9999-12-31'],
      ),
    campagnes: () =>
      lire(
        `SELECT c.id::text AS id, c.plantation_id::text AS plantation_id, p.espece_id::text AS espece_id, p.variete_id::text AS variete_id
           FROM campagne c JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = $1
          WHERE c.ferme_id = $1 AND c.supprime_le IS NULL AND p.supprime_le IS NULL ORDER BY c.id`,
      ),
    culturesPlacees: ({ serieIds, plantationIds }) =>
      lire(`SELECT DISTINCT serie_id::text AS serie_id, plantation_id::text AS plantation_id FROM occupation WHERE ferme_id = $1 AND supprime_le IS NULL AND (serie_id = ANY ($2::uuid[]) OR plantation_id = ANY ($3::uuid[]))`, [serieIds, plantationIds]),
    // T157 : la mise en place d'une série déplacée depuis vaut pour toutes ses planches d'aujourd'hui, comme sur le téléphone (journal-reel.ts).
    realises: (serieIds) =>
      lire(
        `SELECT ${MAILLON}, e.type, e.detail->>'etape' AS etape,
                CASE WHEN e.detail->>'etape' IN ('plantation', 'semis_direct') AND NOT EXISTS (
                  SELECT 1 FROM occupation o WHERE o.ferme_id = $1 AND o.serie_id = e.serie_id AND o.supprime_le IS NULL AND o.emplacement_id = ANY (e.emplacement_ids)
                ) THEN '[]' ELSE to_json(e.emplacement_ids)::text END AS emplacement_ids
           FROM evenement e WHERE e.ferme_id = $1 AND e.serie_id = ANY ($2::uuid[]) AND e.type IN ('realise', 'recolte')`,
        [serieIds],
      ),
    recoltes: ({ du, au }) =>
      lire(
        `SELECT ${MAILLON}, ${CULTURE}, CASE WHEN jsonb_typeof(e.detail->'quantite') = 'number' THEN (e.detail->>'quantite')::float8 END AS quantite, e.detail->>'unite' AS unite
           FROM evenement e ${JOINTURE_CULTURE}
          WHERE e.ferme_id = $1 AND e.type = 'recolte' AND (e.date BETWEEN $2::date AND $3::date OR e.remplace_evenement_id IS NOT NULL)`,
        [du, au],
      ),
    traitements: (depuis) =>
      lire(
        `SELECT ${MAILLON}, ${CULTURE}, e.detail->>'produitPhytoId' AS produit, e.detail->>'recolteAutoriseeLe' AS autorisee, pr.nom_commercial AS nom_produit
           FROM evenement e ${JOINTURE_CULTURE} LEFT JOIN produit_phyto pr ON pr.id::text = lower(e.detail->>'produitPhytoId') AND ${DE_LA_FERME('pr')}
          WHERE e.ferme_id = $1 AND e.type = 'traitement' AND (e.date >= $2::date OR e.remplace_evenement_id IS NOT NULL)`,
        [depuis],
      ),
    // Les lignes que l'écran Aujourd'hui lit sur le téléphone (lireJournee) : séries et campagnes en cours, saisies en vigueur.
    async taches() {
      const lignesEspeces = await especes();
      const lignesVarietes = await varietes();
      const noms = (lignes: readonly LigneOutil[]) => new Map(lignes.map((l) => [l.id, l.nom]));
      const [parEspece, parVariete] = [noms(lignesEspeces), noms(lignesVarietes)];
      const campagnes = await lire(
        `SELECT c.id::text AS id, p.id::text AS plantation_id, c.debut_recolte_prevu::text AS debut_recolte_prevu, c.fin_recolte_prevue::text AS fin_recolte_prevue,
                p.nombre_plants::float8 AS nombre_plants, p.date_arrachage::text AS date_arrachage, p.espece_id::text AS espece_id, p.variete_id::text AS variete_id
           FROM campagne c JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = $1
          WHERE c.ferme_id = $1 AND c.supprime_le IS NULL AND p.supprime_le IS NULL AND (c.fin_recolte_prevue IS NULL OR c.fin_recolte_prevue >= $2::date)`,
        [aujourdhui],
      );
      return {
        especes: lignesEspeces,
        varietes: lignesVarietes,
        campagnes: campagnes.map((l) => ({ ...l, espece: parEspece.get(l.espece_id) ?? null, variete: parVariete.get(l.variete_id) ?? null })),
        series: await lire(
          `SELECT id::text AS id, statut, parametres::text AS parametres, prevu_semis_pepiniere::text AS prevu_semis_pepiniere, prevu_mise_en_place::text AS prevu_mise_en_place,
                  prevu_debut_recolte::text AS prevu_debut_recolte, prevu_fin_recolte::text AS prevu_fin_recolte, longueur_m::float8 AS longueur_m, nombre_plants::float8 AS nombre_plants,
                  espece_id::text AS espece_id, variete_id::text AS variete_id
             FROM serie WHERE ferme_id = $1 AND supprime_le IS NULL AND statut IN ('prevue', 'en_cours') ORDER BY id`,
        ),
        occupations: await lire(
          `SELECT o.serie_id::text AS serie_id, o.plantation_id::text AS plantation_id, em.id::text AS emplacement_id, em.code, z.nom AS zone
             FROM occupation o
             JOIN emplacement em ON em.id = o.emplacement_id AND em.ferme_id = $1 AND em.supprime_le IS NULL AND em.actif_du <= $2::date AND (em.actif_au IS NULL OR em.actif_au > $2::date)
             LEFT JOIN zone z ON z.id = em.zone_id AND z.ferme_id = $1
            WHERE o.ferme_id = $1 AND o.supprime_le IS NULL`,
          [aujourdhui],
        ),
        realises: await lire(
          `SELECT e.serie_id::text AS serie_id, e.campagne_id::text AS campagne_id, e.type, CASE e.type WHEN 'realise' THEN e.detail->>'etape' END AS etape, min(e.date)::text AS date,
                  (json_agg(e.emplacement_ids) FILTER (WHERE e.type = 'realise' AND e.detail->>'etape' = 'arrachage'))::text AS arrachees
             ${EN_VIGUEUR} AND e.type IN ('realise', 'recolte') GROUP BY 1, 2, 3, 4`,
        ),
        interventions: await lire(
          `SELECT e.serie_id::text AS serie_id, e.date::text AS date, e.detail->>'categorie' AS categorie, e.detail->>'type' AS type_intervention, e.detail->>'occurrenceVisee' AS occurrence_visee
             ${EN_VIGUEUR} AND e.type = 'intervention' AND e.serie_id IS NOT NULL`,
        ),
      };
    },
  };
}
