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
 *   « Unité » (valeurs 'L', 'mL', 'kg', 'g' ; à choisir au premier mouvement, ensuite celles de la
 *   grandeur du stock ; toujours écrit en 'L' ou 'kg'), « Date » (aujourd'hui),
 *   « N° de lot » (facultatif), « Enregistrer ». Refus : role="alert", rien d'écrit.
 *   « 1.000 » est refusé (ambigu) ; [data-testid="quantite-lue"] redit la quantité. Daté d'avant le
 *   dernier comptage : « Avant le comptage du JJ/MM : déjà compris, le reste ne changera pas. »
 * - « Compter <nom> » : dialogue « Compter <nom> », champ « Quantité comptée », « Date » (jamais future), « Enregistrer » :
 *   écrit UN mouvement 'inventaire' portant la quantité COMPTÉE (0 permis).
 * - « Historique <nom> » : dialogue « Historique <nom> », une ligne
 *   [data-testid="mouvement-produit"][data-mouvement=<id>] par mouvement (date JJ/MM, quantité,
 *   motif, n° de lot), avec un bouton « Annuler … » : en UN tap, écrit une ligne 'annulation'
 *   (quantité 0, mouvement_annule_id, même unité) ; les deux restent. Pas de bouton sur une
 *   annulation ni sur un mouvement déjà annulé. Jamais UPDATE ni DELETE.
 *   Après l'annulation : focus sur la ligne, [data-testid="annonce-annulation"] dit le nouveau reste.
 *   Tant que l'historique est ouvert, ses lignes ne bougent pas : la ligne annulée reste à sa place, barrée, et porte à la
 *   place du bouton l'« annulé » de son annulation ([data-mouvement] de celle-ci) ; les lignes neuves se voient à la réouverture.
 * - Un appui au même endroit dans les 700 ms qui suivent un geste est ignoré (double appui) ; ailleurs, il compte.
 *   « Perdu, périmé » : même dialogue, écrit une 'perte' (quantité négative).
 * - Archiver un produit qui a du stock : dit, puis « Archiver quand même » ; [data-testid="archives-en-stock"] les liste.
 * - L'unité du premier mouvement est imposée : l'autre unité n'est jamais écrite.
 * - `cree_le` = `maintenant()` : l'ordre du calcul en dépend.
 * - Chaque geste = UNE transaction ; ligne acceptée par `validerMouvementProduitPhyto`.
 *
 * ## Saisie d'un traitement (`SaisieTraitement`)
 *
 * - Ferme sans mouvement : rien ne change.
 * - Liste « Produit » ouverte : son ordre ne bouge plus ; il se met à jour à l'ouverture suivante.
 * - Planche cochée sans largeur et rien de tapé : surface enregistrée 0, « inconnue », et c'est dit avant.
 * - Avec du stock, liste « Produit », trois groupes dans l'ordre : en stock (reste > 0) et
 *   autorisé sur la culture (usage e-phy, ou hors e-phy) ; en stock sans usage trouvé pour elle
 *   (« sans usage » écrit dans l'option) ; les autres, « à acheter ». Les valeurs des options
 *   restent les ids des produits.
 * - Produit suivi choisi, dose et surface saisies : [data-testid="stock-apres"] « Reste après
 *   traitement : 4,52 L » ; surface incomplète (planche sans largeur, rien de tapé) : enregistrée 0,
 *   « surface inconnue », donc non décomptée ; quantité non calculable : le même élément dit « non décompté ».
 * - Reste après < 0 : [data-testid="stock-insuffisant"] « Pas assez en stock … », jamais bloquant.
 * - Produit retiré d'e-phy (avec ou sans stock) : [data-testid="avertissement-retrait"] « … retiré le JJ/MM/AAAA … ».
 * - Enregistrer n'écrit AUCUN mouvement : la consommation se calcule.
 */
export {};
