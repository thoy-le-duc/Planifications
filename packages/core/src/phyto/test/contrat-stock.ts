/**
 * Contrat de T195 côté cœur — stock de produits de traitement
 * (docs/backlog/T195-stock-produits.md, Règles et Conception). Les tests lisent ces fonctions sur
 * `@planif/core` sans les importer par leur nom : leur typage ne dépend que de ce fichier.
 *
 * Unités : les mouvements sont en L ou en kg (6 décimales au plus, comme en base) ; les restes sont
 * en ENTIERS, microlitres (L) ou microgrammes (kg), comme `calculerAVerser` (T196). Aucun calcul
 * en virgule flottante : dix achats de 0,1 L font exactement 1 000 000 µL.
 *
 * Calcul (`calculerStockPhyto`) : une ligne par produit ayant AU MOINS UN mouvement.
 *   reste = somme des mouvements − consommation
 *   consommation = `calculerAVerser` (dose, une surface) des traitements EN VIGUEUR
 *   (`enVigueurDesTraitements`) du produit, datés du jour du premier mouvement du produit (compris)
 *   ou après. Quantité non calculable (dose par hectolitre, surface inconnue (0), unité inconnue,
 *   masse contre volume) : pas décompté, l'id de l'événement est dans `nonComptes`.
 * Le reste peut être négatif : il est dit tel quel.
 */
import type { Quantite } from '../../domaine/index.ts';

export type UniteStockPhyto = 'L' | 'kg';
export type MotifMouvementPhyto = 'achat' | 'perte' | 'inventaire';

export interface MouvementPhytoLu {
  readonly id: string;
  readonly produitPhytoId: string;
  readonly date: string;
  /** Signée, en `unite`. */
  readonly quantite: number;
  readonly unite: UniteStockPhyto;
  readonly motif: MotifMouvementPhyto;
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
  /** Ids des traitements en vigueur, depuis le premier mouvement, non décomptés. */
  readonly nonComptes: readonly string[];
}

export interface ModuleStockPhyto {
  calculerStockPhyto(d: { readonly mouvements: readonly MouvementPhytoLu[]; readonly traitements: readonly TraitementStock[] }): readonly StockProduit[];
  /** Quantité (signée, en L ou kg) du mouvement d'inventaire : compté − reste affiché ; null : aucun écart. */
  quantiteInventaire(resteMicro: number, compte: number): number | null;
  /** « 4,52 L », « 0 L », « −0,48 L » (signe U+2212 ou -), toujours dans l'unité du stock. */
  formaterStockPhyto(micro: number, unite: UniteStockPhyto): string;
  /**
   * Règles d'une ligne `mouvement_produit_phyto` (colonnes snake_case), rejouées par le serveur et
   * le téléphone : ids uuid ; date calendaire ; quantite nombre fini non nul, 6 décimales au plus,
   * |q| < 1 000 000 ; unite 'L'|'kg' ; motif ; achat > 0, perte < 0, inventaire des deux signes ;
   * numero_lot (100 caractères au plus) et note (500 au plus) facultatifs (texte ou null) ;
   * colonne inconnue refusée.
   */
  validerMouvementProduitPhyto(ligne: Readonly<Record<string, unknown>>): { readonly ok: true; readonly valeur: unknown } | { readonly ok: false; readonly erreur: { readonly message: string } };
}
