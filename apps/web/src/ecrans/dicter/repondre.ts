/**
 * T143 — le téléphone répond à une question : les outils du cœur (@planif/core/outils) sur la base
 * locale. Rien ne part, rien ne s'écrit. Toute lecture et toute jointure est filtrée par la ferme (ou la
 * bibliothèque commune, `ferme_id` nul). Le pendant pour MCP : apps/mcp/src/lecteur-outils.ts.
 */
import { ajouterJours, DAR_MAX_JOURS, type DateCalendaire } from '@planif/core';
import { repondreAvec, type ContexteQuestion, type LecteurOutils, type LigneOutil, type ReponseOutil } from '@planif/core/outils';
import type { PorteDonnees } from '@planif/sync';
import { lireJournee } from '../aujourdhui/calculs.ts';

const DANS = 'SELECT value FROM json_each(?)';
const DE_LA_FERME = (alias: string) => `(${alias}.ferme_id = e.ferme_id OR ${alias}.ferme_id IS NULL)`;

/** La culture d'une saisie : celle de sa série, ou de la plantation de sa campagne. */
const CULTURE = `COALESCE(s.espece_id, p.espece_id) AS espece_id, COALESCE(s.variete_id, p.variete_id) AS variete_id`;
const JOINTURE_CULTURE = `LEFT JOIN serie s ON s.id = e.serie_id AND s.ferme_id = e.ferme_id
  LEFT JOIN campagne c ON c.id = e.campagne_id AND c.ferme_id = e.ferme_id
  LEFT JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = e.ferme_id`;
const MAILLON = 'e.id, e.date, e.horodatage, e.remplace_sorte, e.remplace_evenement_id, e.emplacement_ids, e.serie_id, e.campagne_id';
/** Un détail illisible ne fait pas tomber la réponse : ses champs sont nuls, et le cœur doute. */
const champ = (nom: string) => `CASE WHEN json_valid(e.detail) THEN json_extract(e.detail, '$.${nom}') END`;

/**
 * Les saisies d'un type à des dates, et toutes les corrections et annulations de ce type (une chaîne peut
 * sortir de la période). Deux recherches indexées, comme dans ../aujourdhui/dar.ts ; paramètres : ferme, dates, deux fois.
 */
const duJournal = (type: 'recolte' | 'traitement', dates: string, colonnes: string, jointure = '') => `SELECT ${MAILLON}, ${colonnes} FROM evenement e ${JOINTURE_CULTURE} ${jointure}
  WHERE e.ferme_id = ? AND e.type = '${type}' AND ${dates.replaceAll('DATE', 'e.date')}
  UNION ALL
  SELECT ${MAILLON}, ${colonnes} FROM evenement e ${JOINTURE_CULTURE} ${jointure}
  WHERE e.remplace_evenement_id >= '' AND +e.ferme_id = ? AND +e.type = '${type}' AND NOT (${dates.replaceAll('DATE', '+e.date')})`;

const SQL = {
  zones: 'SELECT id, nom, zone_parente_id FROM zone WHERE ferme_id = ? AND supprime_le IS NULL',
  emplacements: 'SELECT id, zone_id, code, sorte, longueur_m, nombre_pains, actif_du, actif_au FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL',
  especes: 'SELECT id, nom FROM espece WHERE ferme_id = ? OR ferme_id IS NULL ORDER BY ferme_id IS NULL, nom, id',
  varietes: 'SELECT id, espece_id, nom FROM variete WHERE ferme_id = ? OR ferme_id IS NULL ORDER BY ferme_id IS NULL, nom, id',
  /** `ici` : par l'index de l'emplacement, ou toute la ferme. */
  occupations: (ici: boolean) => `SELECT e.id, e.emplacement_id, e.serie_id, e.plantation_id, e.evenement_id, e.longueur_m, e.nombre_places, e.position_m,
      e.prevu_du, e.prevu_au, e.reel_du, e.reel_au, COALESCE(s.espece_id, p.espece_id) AS espece_id, COALESCE(s.variete_id, p.variete_id) AS variete_id, p.precision_date
    FROM occupation e
    LEFT JOIN serie s ON s.id = e.serie_id AND s.ferme_id = e.ferme_id
    LEFT JOIN plantation p ON p.id = e.plantation_id AND p.ferme_id = e.ferme_id
    WHERE ${ici ? `e.emplacement_id IN (${DANS}) AND +e.ferme_id = ?` : 'e.ferme_id = ?'} AND e.supprime_le IS NULL
      AND (e.prevu_au > ? OR e.reel_au > ?) AND (e.prevu_du <= ? OR e.reel_du <= ?)
    ORDER BY e.prevu_du, e.id`,
  campagnes: `SELECT c.id, c.plantation_id, p.espece_id, p.variete_id FROM campagne c JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = c.ferme_id
    WHERE c.ferme_id = ? AND c.supprime_le IS NULL AND p.supprime_le IS NULL ORDER BY c.id`,
  realises: `SELECT e.id, e.serie_id, e.date, e.horodatage, e.remplace_sorte, e.remplace_evenement_id, ${champ('etape')} AS etape
    FROM evenement e WHERE e.serie_id IN (${DANS}) AND e.ferme_id = ? AND e.type IN ('realise', 'recolte')`,
  recoltes: duJournal('recolte', 'DATE BETWEEN ? AND ?', `${CULTURE}, ${champ('quantite')} AS quantite, ${champ('unite')} AS unite`),
  traitements: duJournal('traitement', 'DATE >= ?', `${CULTURE}, ${champ('produitPhytoId')} AS produit, ${champ('recolteAutoriseeLe')} AS autorisee, pr.nom_commercial AS nom_produit`, `LEFT JOIN produit_phyto pr ON pr.id = lower(${champ('produitPhytoId')}) AND ${DE_LA_FERME('pr')}`),
} as const;

function lecteurLocal(porte: PorteDonnees, fermeId: string, aujourdhui: string): LecteurOutils {
  const lire = (sql: string, parametres: readonly unknown[]) => porte.lire<LigneOutil>(sql, parametres);
  return {
    async plan() {
      const [zones, emplacements, especes, varietes] = await Promise.all([SQL.zones, SQL.emplacements, SQL.especes, SQL.varietes].map((sql) => lire(sql, [fermeId])));
      return { zones: zones ?? [], emplacements: emplacements ?? [], especes: especes ?? [], varietes: varietes ?? [] };
    },
    occupations: ({ emplacementIds, du, au }) => {
      const dates = [du, du, au ?? '9999-12-31', au ?? '9999-12-31'];
      return emplacementIds === null ? lire(SQL.occupations(false), [fermeId, ...dates]) : lire(SQL.occupations(true), [JSON.stringify(emplacementIds), fermeId, ...dates]);
    },
    campagnes: () => lire(SQL.campagnes, [fermeId]),
    realises: (serieIds) => lire(SQL.realises, [JSON.stringify(serieIds), fermeId]),
    recoltes: ({ du, au }) => lire(SQL.recoltes, [fermeId, du, au, fermeId, du, au]),
    traitements: (depuis) => lire(SQL.traitements, [fermeId, depuis, fermeId, depuis]),
    // Les lignes de l'écran Aujourd'hui : mêmes requêtes, mêmes travaux.
    taches: () => lireJournee(porte, fermeId, aujourdhui, new Date()),
  };
}

export const repondre = (porte: PorteDonnees, fermeId: string, question: unknown, contexte: ContexteQuestion): Promise<ReponseOutil> => repondreAvec(lecteurLocal(porte, fermeId, contexte.aujourdhui), question, contexte);

/**
 * Lit d'avance ce que les questions lisent (le plan, les occupations du jour, les traitements), pendant que la
 * phrase se dit : sur une grande ferme, la première réponse attendait 1,2 s que la base sorte du disque (CPU ×4). Rien
 * n'est gardé ici, la réponse relit tout : seule la base s'en souvient.
 */
export async function preparerReponses(porte: PorteDonnees, fermeId: string, aujourdhui: string): Promise<void> {
  const l = lecteurLocal(porte, fermeId, aujourdhui);
  try {
    await l.plan();
    await l.occupations({ emplacementIds: null, du: aujourdhui, au: aujourdhui });
    await l.campagnes();
    await l.traitements(ajouterJours(aujourdhui as DateCalendaire, -(DAR_MAX_JOURS + 1)));
  } catch {
    // Base occupée ou fermée : la réponse lira elle-même.
  }
}
