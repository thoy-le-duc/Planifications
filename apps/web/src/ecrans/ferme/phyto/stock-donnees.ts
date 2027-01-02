/**
 * Stock de produits phyto (T195) : lectures et écritures par la porte, hors ligne, dans la ferme ouverte.
 * En ajout seul : un geste est UNE transaction, une ligne acceptée par la règle du serveur
 * (`validerMouvementProduitPhyto`). Le reste n'est jamais écrit : `calculerStockPhyto` du cœur le calcule.
 */
import {
  calculerStockPhyto,
  creerGenerateurId,
  traitementsPourStock,
  validerMouvementProduitPhyto,
  type LigneLocaleRegistre,
  type MotifMouvementPhyto,
  type MouvementPhytoLu,
  type StockProduit,
  type UniteStockPhyto,
} from '@planif/core';
import type { PorteDonnees, RequeteSurveillee } from '@planif/sync';
import type { ContextePhyto, Valeur } from './donnees.ts';

/** Écriture refusée, avec un message clair. */
export class MouvementRefuse extends Error {}

export interface MouvementAffiche extends MouvementPhytoLu {
  readonly numeroLot: string | null;
}

const COLONNES = ['id', 'ferme_id', 'produit_phyto_id', 'date', 'quantite', 'unite', 'motif', 'mouvement_annule_id', 'numero_lot', 'note', 'cree_le'] as const;
const SQL_INSERT = `INSERT INTO mouvement_produit_phyto (${COLONNES.join(', ')}) VALUES (${COLONNES.map(() => '?').join(', ')})`;
const SQL_MOUVEMENTS = 'SELECT id, produit_phyto_id, date, quantite, unite, motif, mouvement_annule_id, numero_lot, cree_le FROM mouvement_produit_phyto WHERE ferme_id = ?';

interface LigneMouvement {
  readonly id: string;
  readonly produit_phyto_id: string;
  readonly date: string;
  readonly quantite: number;
  readonly unite: UniteStockPhyto;
  readonly motif: MotifMouvementPhyto;
  readonly mouvement_annule_id: string | null;
  readonly numero_lot: string | null;
  readonly cree_le: string;
}

const mouvementDe = (l: LigneMouvement): MouvementAffiche => ({
  id: l.id,
  produitPhytoId: l.produit_phyto_id.toLowerCase(),
  date: l.date,
  quantite: l.quantite,
  unite: l.unite,
  motif: l.motif,
  creeLe: l.cree_le,
  mouvementAnnuleId: l.mouvement_annule_id,
  numeroLot: l.numero_lot,
});

export const requeteMouvements = (fermeId: string): RequeteSurveillee<MouvementAffiche> => ({
  sql: SQL_MOUVEMENTS,
  parametres: [fermeId],
  tables: ['mouvement_produit_phyto'],
  convertir: (l) => mouvementDe(l as unknown as LigneMouvement),
});

/**
 * Les traitements que le stock peut avoir à compter : depuis `depuis`, et toute chaîne de correction ou
 * d'annulation en entier (un traitement d'avant a pu être redaté). Les autres, des années de registre parfois,
 * ne sont pas lus. Paramètres : ferme, depuis, ferme.
 */
const SQL_TRAITEMENTS = `SELECT id, ferme_id, type, date, horodatage, remplace_sorte, remplace_evenement_id, detail
  FROM evenement WHERE ferme_id = ? AND type = 'traitement' AND (date >= ? OR remplace_evenement_id IS NOT NULL
    OR id IN (SELECT remplace_evenement_id FROM evenement WHERE ferme_id = ? AND type = 'traitement' AND remplace_evenement_id IS NOT NULL))`;

export const requeteTraitements = (fermeId: string, depuis: string): RequeteSurveillee<LigneLocaleRegistre> => ({ sql: SQL_TRAITEMENTS, parametres: [fermeId, depuis, fermeId], tables: ['evenement'] });

/** Le jour d'où part le calcul du produit compté depuis le plus longtemps ; null : aucun stock suivi. */
export function debutDuStock(mouvements: readonly MouvementPhytoLu[]): string | null {
  return calculerStockPhyto({ mouvements, traitements: [] }).reduce<string | null>((min, s) => (min === null || s.base.date < min ? s.base.date : min), null);
}

/** Le dernier comptage d'où part le reste ; undefined : le produit n'a jamais été compté. */
export const comptageDe = (stock: StockProduit | undefined, mouvements: readonly MouvementAffiche[]): MouvementAffiche | undefined =>
  stock === undefined ? undefined : mouvements.find((m) => m.motif === 'inventaire' && m.id.toLowerCase() === stock.base.id);

/** Comme le calcul : un instant illisible passe avant tous les autres. */
const instantDe = (m: MouvementAffiche): number => {
  const t = Date.parse(m.creeLe.replace(' ', 'T'));
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

/** Noté avant ce comptage (même ordre que le calcul : date, instant, identifiant) : déjà compris dedans. */
export function avantComptage(m: MouvementAffiche, comptage: MouvementAffiche): boolean {
  if (m.date !== comptage.date) return m.date < comptage.date;
  const [a, b] = [instantDe(m), instantDe(comptage)];
  return a === b ? m.id.toLowerCase() < comptage.id.toLowerCase() : a < b;
}

export type Stocks = ReadonlyMap<string, StockProduit>;

export function stocksDe(mouvements: readonly MouvementPhytoLu[], lignes: readonly LigneLocaleRegistre[], fermeId: string): Stocks {
  return new Map(calculerStockPhyto({ mouvements, traitements: traitementsPourStock(lignes, fermeId) }).map((s) => [s.produitPhytoId, s]));
}

/** Le stock de la ferme, lu une fois ; null : elle n'en tient pas, ou tout est annulé (rien d'autre n'est lu). */
export async function lireStocks(porte: PorteDonnees, fermeId: string): Promise<Stocks | null> {
  const mouvements = (await porte.lire<LigneMouvement>(SQL_MOUVEMENTS, [fermeId])).map(mouvementDe);
  const depuis = debutDuStock(mouvements);
  if (depuis === null) return null;
  const r = requeteTraitements(fermeId, depuis);
  return stocksDe(mouvements, await porte.lire<LigneLocaleRegistre>(r.sql, r.parametres), fermeId);
}

// ── Écritures ────────────────────────────────────────────────────────────────────────────────

export interface NouveauMouvement {
  readonly produitPhytoId: string;
  readonly motif: MotifMouvementPhyto;
  readonly quantite: number;
  readonly unite: UniteStockPhyto;
  readonly date: string;
  readonly numeroLot: string | null;
  readonly mouvementAnnuleId: string | null;
}

/** Écrit un mouvement (une transaction). L'unité du stock est relue DANS la transaction : l'autre est refusée. */
export async function ecrireMouvement(ctx: ContextePhyto, m: NouveauMouvement): Promise<void> {
  const maintenant = ctx.maintenant();
  const generer = creerGenerateurId({ horloge: () => maintenant.getTime(), aleatoire: (n) => crypto.getRandomValues(new Uint8Array(n)) });
  const l: Record<(typeof COLONNES)[number], Valeur> = {
    id: generer<'MouvementProduitPhyto'>(),
    ferme_id: ctx.fermeId,
    produit_phyto_id: m.produitPhytoId,
    date: m.date,
    quantite: m.quantite,
    unite: m.unite,
    motif: m.motif,
    mouvement_annule_id: m.mouvementAnnuleId,
    numero_lot: m.numeroLot === null || m.numeroLot.trim() === '' ? null : m.numeroLot.trim(),
    note: null,
    cree_le: maintenant.toISOString(),
  };
  const r = validerMouvementProduitPhyto({ ...l });
  if (!r.ok) throw new MouvementRefuse(r.erreur.message);
  await ctx.porte.ecrireEnsemble([{ sql: SQL_INSERT, parametres: COLONNES.map((c) => l[c]) }], async (lire) => {
    const mouvements = (await lire<LigneMouvement>(`${SQL_MOUVEMENTS} AND produit_phyto_id = ?`, [ctx.fermeId, m.produitPhytoId])).map(mouvementDe);
    if (m.mouvementAnnuleId !== null) {
      if (mouvements.some((x) => x.mouvementAnnuleId === m.mouvementAnnuleId)) throw new MouvementRefuse('ce mouvement est déjà annulé');
      return;
    }
    const unite = calculerStockPhyto({ mouvements, traitements: [] })[0]?.unite;
    if (unite !== undefined && unite !== m.unite) throw new MouvementRefuse(`le stock de ce produit se compte en ${unite}`);
  });
}

/** Un tap : l'annulation désigne le mouvement ; les deux restent dans l'historique. */
export function annulerMouvement(ctx: ContextePhyto, m: MouvementAffiche, aujourdhui: string): Promise<void> {
  return ecrireMouvement(ctx, { produitPhytoId: m.produitPhytoId, motif: 'annulation', quantite: 0, unite: m.unite, date: aujourdhui, numeroLot: null, mouvementAnnuleId: m.id });
}
