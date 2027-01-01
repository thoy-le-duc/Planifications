/**
 * Contrat de T195 côté écrans (docs/backlog/T195-stock-produits.md). Tout marche hors ligne ;
 * tout se lit dans la base du téléphone (`mouvement_produit_phyto`, traitements du journal),
 * filtré par la ferme ouverte. Quantités affichées par `formaterStockPhyto` (cœur) : « 4,52 L ».
 *
 * ## Ferme > Produits phyto (`EcranProduitsPhyto`, dialogue « Produits phyto »)
 *
 * - Ferme SANS aucun mouvement : un bouton « Suivre mon stock », aucun [data-testid="stock-produit"],
 *   aucun bouton « Acheter … » ni « Compter … ». Un tap fait apparaître, par produit non archivé,
 *   « Acheter <nom> » et « Compter <nom> » ; rien n'est écrit.
 * - Dès qu'il y a un mouvement : plus de « Suivre mon stock » ; chaque produit suivi a
 *   [data-testid="stock-produit"][data-produit=<id>] « Reste 5 L » (négatif : « Reste −0,28 L ») ;
 *   « Acheter <nom> » et « Compter <nom> » pour tous ; « Historique <nom> » pour les produits suivis.
 *   Traitements non décomptés : [data-testid="stock-non-comptes"][data-produit=<id>]
 *   « 1 traitement non compté » / « 2 traitements non comptés ». L'écran suit les changements de
 *   la base (mouvements et traitements arrivés par la synchro).
 * - « Acheter <nom> » : dialogue « Acheter <nom> », champ « Quantité » (virgule acceptée), liste
 *   « Unité » (valeurs 'L', 'kg' ; obligatoire au premier mouvement), « Date » (aujourd'hui),
 *   « N° de lot » (facultatif), « Enregistrer ». Refus : role="alert", rien d'écrit.
 * - « Compter <nom> » : dialogue « Compter <nom> », champ « Quantité comptée », « Enregistrer » :
 *   écrit UN mouvement 'inventaire' de l'écart (rien si pas d'écart).
 * - « Historique <nom> » : dialogue « Historique <nom> », une ligne
 *   [data-testid="mouvement-produit"][data-mouvement=<id>] par mouvement (date JJ/MM, quantité,
 *   motif, n° de lot), avec un bouton « Annuler … » : en UN tap, écrit le mouvement contraire
 *   (motif 'inventaire', quantité opposée, même unité) ; les deux restent. Jamais UPDATE ni DELETE.
 * - Chaque geste = UNE transaction ; ligne acceptée par `validerMouvementProduitPhyto`.
 *
 * ## Saisie d'un traitement (`SaisieTraitement`)
 *
 * - Ferme sans mouvement : rien ne change.
 * - Avec du stock, liste « Produit » : d'abord les produits en stock (reste > 0) ET autorisés sur
 *   la culture (usage e-phy, ou hors e-phy), puis les autres ; ceux sans stock portent
 *   « à acheter » dans leur option. Les valeurs des options restent les ids des produits.
 * - Produit suivi choisi, dose et surface saisies : [data-testid="stock-apres"] « Reste après
 *   traitement : 4,52 L » ; quantité non calculable : le même élément dit « non décompté ».
 * - Reste après < 0 : [data-testid="stock-insuffisant"] « Pas assez en stock … », jamais bloquant.
 * - Produit retiré d'e-phy : [data-testid="avertissement-retrait"] « … retiré le JJ/MM/AAAA … ».
 * - Enregistrer n'écrit AUCUN mouvement : la consommation se calcule.
 */
export {};
