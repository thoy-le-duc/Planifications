# T195 — Le stock de produits de traitement

**Demande de Théophane (1er janvier 2027)** : « Il faudrait pouvoir voir les produits et se faire un stock de produits aussi, pour savoir ce qu'on a. On va d'abord chercher là-dedans et on voit s'il faut acheter d'autres trucs ou pas. »

**Constat.** La ferme a une liste de produits (T52) et la recherche e-phy (T53), sans quantité. Le stock existant compte les récoltes, pas les produits.

**Dépend de** : T196 (quantité utilisée). **Critique** : stock, base, synchro. **Périmètre** : `packages/db/`, `apps/api/src/sync/`, `powersync/`, `packages/core/src/phyto/`, `apps/web/src/ecrans/ferme/phyto/`, `apps/web/src/ecrans/aujourdhui/traitement/`.

## Règles

1. Une ligne par produit : quantité restante, en litres ou en kilos. Entrée à l'achat (avec date et numéro de lot s'il est connu), correction après inventaire.
2. Le stock est la **somme des mouvements**, jamais un compteur (modèle de données, section 6) : deux téléphones hors ligne ne se contredisent pas.
3. Un traitement validé sort sa quantité ; annulé ou corrigé, le stock suit.
4. À la saisie : **les produits en stock et autorisés pour cette culture d'abord**, puis les autres, marqués « à acheter ». Le reste après traitement est affiché.
5. Pas assez en stock : c'est dit, jamais bloquant.
6. Un produit dont l'autorisation est retirée est signalé, avec sa date.

## Conception (chef d'équipe, 1er janvier 2027)

- **Une seule table neuve**, `mouvement_produit_phyto`, en ajout seul comme `mouvement_stock` : ferme, produit de la ferme, date, quantité, unité `L` ou `kg`, motif (`achat`, `perte`, `inventaire`, `annulation`), mouvement annulé (pour `annulation` seulement), numéro de lot et note facultatifs, instant de création. Migration qui ne fait qu'ajouter.
- **Un inventaire garde la quantité comptée** (0 permis), pas un écart. Le calcul repart du dernier inventaire non annulé : deux inventaires faits hors ligne ne s'additionnent pas, le plus récent compte (date, puis instant de création, puis identifiant).
- **La consommation ne s'écrit pas, elle se calcule** : dose × surface des traitements **en vigueur** de ce produit (`calculerAVerser`, T196). Annulé, corrigé, redaté : le stock suit sans rien écrire.
- **Reste** = quantité du dernier inventaire (ou 0 au premier mouvement) + achats − pertes − traitements **postérieurs**. Postérieur : date plus tardive ; le même jour, instant de saisie plus tardif. Un traitement corrigé garde l'instant de la saisie d'origine. Un traitement daté d'avant l'inventaire mais noté après n'est pas déduit : il était déjà parti du bidon.
- Traitement dont la quantité ne se calcule pas (dose par hectolitre, surface inconnue, autre unité, masse contre volume) : **pas décompté, et c'est dit** (« 2 traitements non comptés »), avec de quoi corriger par un inventaire.
- Un mouvement faux s'annule en un tap par une ligne `annulation` qui le désigne ; l'historique garde les deux. Une annulation ne s'annule pas ; on ressaisit.
- L'unité d'un produit est celle de son premier mouvement non annulé. Un mouvement dans l'autre unité est refusé à la saisie ; arrivé par la synchro, il est montré « non compté ».
- Produits de la ferme seulement ; un produit de la bibliothèque commune est refusé.
- À la saisie d'un traitement, trois groupes : en stock et autorisé sur la culture ; en stock sans usage trouvé pour elle (dit en toutes lettres) ; à acheter. Un produit retiré est signalé partout, avec ou sans stock.
- Tout membre actif peut écrire, comme les produits fertilisants. Le serveur vérifie ferme, produit, unité, motif, bornes, signe.
- Une ferme sans aucun mouvement ne voit que le bouton « Suivre mon stock » dans Ferme > Produits phyto ; la saisie d'un traitement ne change pas.

### Décisions à la réalisation (1er janvier 2027)

- `mouvement_annule_id` n'est pas unique ; annulation = quantité 0, perte négative, inventaire ≥ 0 ; une double annulation n'a pas d'effet de plus ; tout annulé, le produit n'a plus de ligne de stock.
- Le serveur **garde le `cree_le` du téléphone** pour cette table seule. Les événements n'ont qu'une borne sur leur heure (2000 à 2100) et les traitements une borne sur leur date (jour du serveur + 1, T80). Choisi : même borne de date qu'un traitement, et refus d'une heure en avance de plus de **7 jours**. Refusée plutôt que ramenée : réécrire l'heure changerait l'ordre du calcul d'un téléphone à l'autre, et un renvoi ne serait plus identique.
- Ordre d'un traitement : `evenement.horodatage` de la saisie d'origine.
- Autre unité : refusée à la saisie, acceptée par le serveur, montrée « non comptée ».
- Produit retiré : signalé à la saisie d'un traitement ; dans Ferme > Produits phyto seulement si le catalogue e-phy est déjà lu dans la session, jamais chargé pour cela (T53). En stock, il passe dans le groupe « à vérifier ».
- Catalogue e-phy absent, ou produit sans N° AMM connu : rien ne dit qu'il n'est pas autorisé, il reste dans le premier groupe.
- Flux PowerSync : la table descend dans le flux `mouvement_stock` (`queries`, même filtre par ferme). Un flux à part faisait dépasser le plafond de 1 000 résultats à un compte de 14 fermes (1 015, règle de T111).
- Pas de ligne dans `modification` (sa contrainte liste les tables : l'étendre modifierait une table existante) : l'auteur d'un mouvement n'est donc pas gardé.

### Décisions à la relecture (1er janvier 2027)

- Un mouvement d'avant le dernier comptage ne change pas le reste : dit avant d'enregistrer, et dans l'historique.
- Surface incomplète (planche sans largeur, rien de tapé) : enregistrée 0, « surface inconnue » (T188, T192), jamais une somme trop petite ; l'écran invite d'abord à la taper.
- Les quantités se tapent en L, mL, kg ou g et s'écrivent en L ou en kg ; « 1.000 » est refusé (T196).
- La liste « Produit » ouverte ne bouge plus ; le stock se lit dès que les cultures sont lues.
- Un mouvement refusé par le serveur est nommé (« Achat de … ») : le résumé de T10k couvre cette table, sans migration.
- « Perdu, périmé » est dans l'historique. Archiver un produit qui a du stock se confirme ; il reste cité dans « Archivés ».

### Décisions à la contre-relecture (2 janvier 2027)

- Double appui (gants), dans tout « Produits phyto » : pendant 700 ms, un appui au même endroit (40 px) que le précédent est ignoré ; un appui ailleurs compte toujours.
- L'historique ouvert ne bouge pas : la ligne annulée reste à sa place, barrée ; une saisie reçue pendant ce temps est dite, et visible à la réouverture.
- Dose et surface d'un traitement : « 1.200 » est refusé, comme dans le stock ; « 0.125 » et « 1 200 » sont lus.
- Un comptage du même jour reçu pendant une saisie est jugé à l'heure de la saisie : plus de « déjà compris » à tort.

## Critères d'acceptation

- [x] Tests rouges d'abord : entrée, sortie, annulation, correction, deux téléphones hors ligne, autre ferme.
- [x] Une ferme qui ne tient pas de stock ne voit rien changer.
- [x] Dans l'export complet.
