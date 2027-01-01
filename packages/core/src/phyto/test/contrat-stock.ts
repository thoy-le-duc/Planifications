/**
 * Contrat de T195 côté cœur — stock de produits de traitement
 * (docs/backlog/T195-stock-produits.md, Règles et Conception). Les tests lisent ces fonctions sur
 * `@planif/core` sans les importer par leur nom : leur typage ne dépend que de ce fichier.
 *
 * Unités : les mouvements sont en L ou en kg (6 décimales au plus), les restes en ENTIERS,
 * microlitres ou microgrammes. Aucun calcul en virgule flottante.
 *
 * Ordre des mouvements et des traitements : date, puis instant de saisie (comparé comme un instant,
 * pas comme un texte), puis identifiant. Instant : `creeLe` d'un mouvement (posé par le téléphone,
 * gardé tel quel par le serveur) ; `horodatage` de la saisie D'ORIGINE d'un traitement.
 *
 * Calcul (`calculerStockPhyto`) : une ligne par produit ayant au moins un mouvement NON ANNULÉ
 * (hors lignes d'annulation).
 *   base  = dernier inventaire non annulé (sa quantité comptée), sinon 0 au premier mouvement ;
 *   reste = base + achats + pertes (négatives) − traitements, tous POSTÉRIEURS à la base.
 *   Traitements : ceux EN VIGUEUR (`enVigueurDesTraitements`), `calculerAVerser` (dose, surface).
 *   Quantité non calculable : pas décompté, id dans `nonComptes` (postérieurs à la base seulement).
 * Unité : celle du premier mouvement non annulé ; un mouvement dans l'autre unité ne compte pas, son
 * id est dans `mouvementsNonComptes`.
 * Annulation : une ligne `annulation` retire le mouvement qu'elle désigne. Sans effet si la cible
 * est inconnue, d'un autre produit ou elle-même une annulation. Deux annulations d'une même cible :
 * comme une seule.
 */
import type { Quantite } from '../../domaine/index.ts';

export type UniteStockPhyto = 'L' | 'kg';
export type MotifMouvementPhyto = 'achat' | 'perte' | 'inventaire' | 'annulation';

export interface MouvementPhytoLu {
  readonly id: string;
  readonly produitPhytoId: string;
  readonly date: string;
  /** En `unite` : achat > 0, perte < 0, inventaire = quantité comptée (≥ 0), annulation = 0. */
  readonly quantite: number;
  readonly unite: UniteStockPhyto;
  readonly motif: MotifMouvementPhyto;
  /** Instant de saisie sur le téléphone. */
  readonly creeLe: string;
  /** Mouvement désigné : si et seulement si motif = 'annulation'. */
  readonly mouvementAnnuleId: string | null;
}

/** Un événement de traitement, tel qu'écrit au journal (chaînes de correction comprises). */
export interface TraitementStock {
  readonly id: string;
  readonly horodatage: string;
  readonly date: string;
  readonly remplaceSorte: 'correction' | 'annulation' | null;
  readonly remplaceEvenementId: string | null;
  readonly produitPhytoId: string;
  readonly dose: Quantite;
  /** 0 : inconnue. */
  readonly surfaceTraiteeM2: number;
}

export interface StockProduit {
  readonly produitPhytoId: string;
  readonly unite: UniteStockPhyto;
  /** µL ou µg ; négatif permis. */
  readonly reste: number;
  /** Ids des traitements en vigueur, postérieurs à la base, non décomptés. */
  readonly nonComptes: readonly string[];
  /** Ids des mouvements dans l'autre unité. */
  readonly mouvementsNonComptes: readonly string[];
}

export interface ModuleStockPhyto {
  calculerStockPhyto(d: { readonly mouvements: readonly MouvementPhytoLu[]; readonly traitements: readonly TraitementStock[] }): readonly StockProduit[];
  /** « 4,52 L », « 0 L », « −0,48 L » (signe U+2212 ou -), toujours dans l'unité du stock. */
  formaterStockPhyto(micro: number, unite: UniteStockPhyto): string;
  /**
   * Règles d'une ligne `mouvement_produit_phyto` (colonnes snake_case), rejouées par le serveur et
   * le téléphone : ids uuid ; date calendaire ; quantite nombre fini, 6 décimales au plus,
   * ou 0, 6 décimales au plus, |q| < 1 000 000 ; unite 'L'|'kg' ; motif ; achat > 0, perte < 0,
   * inventaire ≥ 0, annulation = 0 ; mouvement_annule_id : uuid si et seulement si annulation,
   * jamais son propre id ; cree_le : instant ISO avec fuseau, obligatoire ; numero_lot (100
   * caractères au plus) et note (500 au plus) facultatifs ; colonne inconnue refusée.
   */
  validerMouvementProduitPhyto(ligne: Readonly<Record<string, unknown>>): { readonly ok: true; readonly valeur: unknown } | { readonly ok: false; readonly erreur: { readonly message: string } };
}
