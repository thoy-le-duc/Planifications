/**
 * T143 — le téléphone répond à une question : les outils du cœur (@planif/core/outils) sur la base
 * locale. Rien ne part, rien ne s'écrit. Toute lecture et toute jointure est filtrée par la ferme (ou la
 * bibliothèque commune, `ferme_id` nul). Le pendant pour MCP : apps/mcp/src/lecteur-outils.ts.
 */
import { ajouterJours, DAR_MAX_JOURS, type DateCalendaire } from '@planif/core';
import { repondreAvec, type ContexteQuestion, type LecteurOutils, type LigneOutil, type LignesPlan, type ReponseOutil } from '@planif/core/outils';
import type { PorteDonnees } from '@planif/sync';
import { lireJournee } from '../aujourdhui/calculs.ts';
import { lireJournalDeFerme, lireJournalReel } from '../plan/journal-reel.ts';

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
 * Les récoltes de la période, et toutes les corrections et annulations de récoltes (une chaîne peut en sortir).
 * Deux recherches indexées, comme dans ../aujourdhui/dar.ts ; paramètres : ferme, dates, deux fois.
 */
const RECOLTES = ['e.ferme_id = ? AND e.date', "e.remplace_evenement_id >= '' AND +e.ferme_id = ? AND +e.date NOT"]
  .map((ou) => `SELECT ${MAILLON}, ${CULTURE}, ${champ('quantite')} AS quantite, ${champ('unite')} AS unite FROM evenement e ${JOINTURE_CULTURE}
  WHERE ${ou} BETWEEN ? AND ? AND ${ou.startsWith('e.ferme') ? '' : '+'}e.type = 'recolte'`)
  .join(' UNION ALL ');

const SQL = {
  zones: 'SELECT id, nom, zone_parente_id FROM zone WHERE ferme_id = ? AND supprime_le IS NULL',
  emplacements: 'SELECT id, zone_id, code, sorte, longueur_m, nombre_pains, actif_du, actif_au FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL',
  especes: 'SELECT id, nom FROM espece WHERE ferme_id = ? OR ferme_id IS NULL ORDER BY ferme_id IS NULL, nom, id',
  varietes: 'SELECT id, espece_id, nom FROM variete WHERE ferme_id = ? OR ferme_id IS NULL ORDER BY ferme_id IS NULL, nom, id',
  /** `ici` : par l'index de l'emplacement, ou toute la ferme. */
  occupations: (ici: boolean) => `SELECT e.id, e.emplacement_id, e.serie_id, e.plantation_id, e.evenement_id, e.longueur_m, e.nombre_places, e.position_m,
      e.prevu_du, e.prevu_au, e.reel_du, e.reel_au, COALESCE(s.espece_id, p.espece_id) AS espece_id, COALESCE(s.variete_id, p.variete_id) AS variete_id, p.precision_date, s.statut AS statut_serie
    FROM occupation e
    LEFT JOIN serie s ON s.id = e.serie_id AND s.ferme_id = e.ferme_id
    LEFT JOIN plantation p ON p.id = e.plantation_id AND p.ferme_id = e.ferme_id
    WHERE ${ici ? `e.emplacement_id IN (${DANS}) AND +e.ferme_id = ?` : 'e.ferme_id = ?'} AND e.supprime_le IS NULL
      AND (e.prevu_au > ? OR e.reel_au > ?) AND (e.prevu_du <= ? OR e.reel_du <= ?)
    ORDER BY e.prevu_du, e.id`,
  campagnes: `SELECT c.id, c.plantation_id, p.espece_id, p.variete_id FROM campagne c JOIN plantation p ON p.id = c.plantation_id AND p.ferme_id = c.ferme_id
    WHERE c.ferme_id = ? AND c.supprime_le IS NULL AND p.supprime_le IS NULL ORDER BY c.id`,
  /** Deux recherches dans l'index ferme_culture, comme SQL_OCCUPATIONS d'Aujourd'hui. */
  culturesPlacees: `SELECT DISTINCT serie_id, plantation_id FROM occupation WHERE ferme_id = ?1 AND serie_id IN (SELECT value FROM json_each(?2)) AND supprime_le IS NULL
    UNION ALL SELECT DISTINCT serie_id, plantation_id FROM occupation WHERE ferme_id = ?1 AND serie_id IS NULL AND plantation_id IN (SELECT value FROM json_each(?3)) AND supprime_le IS NULL`,
  recoltes: RECOLTES,
  /** Par l'index ferme_type : les traitements seuls. Chercher leurs corrections parmi toutes celles du journal coûtait 1,2 s à froid (grande ferme, CPU ×4). */
  traitements: `SELECT ${MAILLON}, ${CULTURE}, ${champ('produitPhytoId')} AS produit, ${champ('recolteAutoriseeLe')} AS autorisee, pr.nom_commercial AS nom_produit
    FROM evenement e ${JOINTURE_CULTURE} LEFT JOIN produit_phyto pr ON pr.id = lower(${champ('produitPhytoId')}) AND ${DE_LA_FERME('pr')}
    WHERE e.ferme_id = ? AND e.type = 'traitement' AND (e.date >= ? OR e.remplace_evenement_id IS NOT NULL)`,
} as const;

/** Au-delà, le journal se lit comme pour toute la ferme. */
const SERIES_OUVERTES = 150;

type Lire = (sql: string, parametres: readonly unknown[]) => Promise<readonly LigneOutil[]>;

async function lirePlan(lire: Lire, fermeId: string): Promise<LignesPlan> {
  const [zones, emplacements, especes, varietes] = await Promise.all([SQL.zones, SQL.emplacements, SQL.especes, SQL.varietes].map((sql) => lire(sql, [fermeId])));
  return { zones: zones ?? [], emplacements: emplacements ?? [], especes: especes ?? [], varietes: varietes ?? [] };
}

/** Le plan (zones, planches, noms) lu d'avance par l'écran ouvert, d'une ferme ; oublié dès qu'une de ces tables change. */
interface Prepare {
  readonly fermeId: string;
  plan: Promise<LignesPlan> | null;
  /** Une question est arrivée : la lecture d'avance s'arrête. */
  interroge: boolean;
}
const plans = new WeakMap<PorteDonnees, Prepare>();

function lecteurLocal(porte: PorteDonnees, fermeId: string, aujourdhui: string): LecteurOutils {
  const lire = (sql: string, parametres: readonly unknown[]) => porte.lire<LigneOutil>(sql, parametres);
  /** Les dernières occupations lues : celles des séries dont le journal se demande ensuite. */
  let occupees: readonly LigneOutil[] = [];
  return {
    plan: () => {
      const prepare = plans.get(porte);
      if (prepare?.fermeId !== fermeId) return lirePlan(lire, fermeId);
      return (prepare.plan ??= lirePlan(lire, fermeId).catch((erreur: unknown) => {
        // Une lecture ratée ne se garde pas.
        prepare.plan = null;
        throw erreur;
      }));
    },
    occupations: async ({ emplacementIds, du, au }) => {
      const dates = [du, du, au ?? '9999-12-31', au ?? '9999-12-31'];
      occupees = await (emplacementIds === null ? lire(SQL.occupations(false), [fermeId, ...dates]) : lire(SQL.occupations(true), [JSON.stringify(emplacementIds), fermeId, ...dates]));
      return occupees;
    },
    campagnes: () => lire(SQL.campagnes, [fermeId]),
    culturesPlacees: ({ serieIds, plantationIds }) => lire(SQL.culturesPlacees, [fermeId, JSON.stringify(serieIds), JSON.stringify(plantationIds)]),
    // T157 : la lecture de Planches et de la 3D, pour dire le même chiffre.
    realises: async (serieIds) =>
      (await (serieIds.length > SERIES_OUVERTES ? lireJournalDeFerme(porte, fermeId, occupees.filter((o) => serieIds.includes(String(o.serie_id)))) : lireJournalReel(porte, fermeId, serieIds))).saisies.map((s) => ({
        id: s.id,
        serie_id: s.serieId,
        type: s.type,
        etape: s.etape,
        date: s.date,
        horodatage: s.horodatage,
        emplacement_ids: JSON.stringify(s.emplacementIds),
        remplace_sorte: s.remplaceSorte,
        remplace_evenement_id: s.remplaceEvenementId,
      })),
    recoltes: ({ du, au }) => lire(SQL.recoltes, [fermeId, du, au, fermeId, du, au]),
    traitements: (depuis) => lire(SQL.traitements, [fermeId, depuis]),
    // Les lignes de l'écran Aujourd'hui : mêmes requêtes, mêmes travaux.
    taches: () => lireJournee(porte, fermeId, aujourdhui, new Date()),
  };
}

export function repondre(porte: PorteDonnees, fermeId: string, question: unknown, contexte: ContexteQuestion): Promise<ReponseOutil> {
  const prepare = plans.get(porte);
  if (prepare !== undefined) prepare.interroge = true;
  return repondreAvec(lecteurLocal(porte, fermeId, contexte.aujourdhui), question, contexte);
}

/**
 * Pendant que la phrase se dit : le plan, gardé tant que l'écran est ouvert, puis les campagnes, les traitements
 * et ce qui occupe chaque zone, lus une fois pour que la base les ait sous la main (rien d'autre n'est gardé :
 * la réponse relit). Rend de quoi arrêter.
 */
export function preparerReponses(porte: PorteDonnees, fermeId: string, aujourdhui: string): () => void {
  const prepare: Prepare = { fermeId, plan: null, interroge: false };
  plans.set(porte, prepare);
  // Le premier appel dit seulement que l'écoute a commencé.
  let commencee = false;
  const arreter = porte.surveiller({ sql: 'SELECT 1 AS signal', tables: ['zone', 'emplacement', 'espece', 'variete'] }, () => {
    if (commencee) prepare.plan = null;
    commencee = true;
  });
  const l = lecteurLocal(porte, fermeId, aujourdhui);
  const lire = async (): Promise<void> => {
    const depuis = ajouterJours(aujourdhui as DateCalendaire, -(DAR_MAX_JOURS + 1));
    const { zones, emplacements } = await l.plan();
    await l.campagnes();
    await l.traitements(depuis);
    // Zone par zone : une question posée entre-temps passe devant, et arrête là.
    for (const z of zones) {
      if (plans.get(porte) !== prepare || prepare.interroge) return;
      const lues = await l.occupations({ emplacementIds: emplacements.flatMap((e) => (e.zone_id === z.id && typeof e.id === 'string' ? [e.id] : [])), du: depuis, au: null });
      await l.realises(lues.flatMap((o) => (typeof o.serie_id === 'string' ? [o.serie_id] : [])));
    }
  };
  // Base occupée ou fermée : la réponse lira elle-même.
  lire().catch(() => undefined);
  return () => {
    arreter();
    if (plans.get(porte) === prepare) plans.delete(porte);
  };
}
