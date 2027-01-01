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

- **Une seule table neuve**, `mouvement_produit_phyto`, en ajout seul comme `mouvement_stock` : ferme, produit de la ferme, date, quantité (+ ou −), unité `L` ou `kg`, motif (`achat`, `perte`, `inventaire`), numéro de lot et note facultatifs. Migration qui ne fait qu'ajouter : aucune table existante modifiée.
- **La consommation ne s'écrit pas, elle se calcule** : dose × surface des traitements **en vigueur** de ce produit (`calculerAVerser`, T196), depuis le jour du premier mouvement du produit. Annulé, corrigé, redaté : le stock suit sans rien écrire.
- Reste = somme des mouvements − consommation. Un inventaire écrit l'écart entre ce qui est compté et ce qui est affiché.
- Traitement dont la quantité ne se calcule pas (dose par hectolitre, surface inconnue, autre unité, masse contre volume) : **pas décompté, et c'est dit** (« 2 traitements non comptés »), avec de quoi corriger par un inventaire.
- Un mouvement faux s'annule par un mouvement contraire, en un tap ; l'historique garde les deux.
- Tout membre actif peut écrire, comme les produits fertilisants. Le serveur vérifie ferme, produit, unité, motif, bornes, signe.
- Une ferme sans aucun mouvement ne voit que le bouton « Suivre mon stock » dans Ferme > Produits phyto ; la saisie d'un traitement ne change pas.

## Critères d'acceptation

- [ ] Tests rouges d'abord : entrée, sortie, annulation, correction, deux téléphones hors ligne, autre ferme.
- [ ] Une ferme qui ne tient pas de stock ne voit rien changer.
- [ ] Dans l'export complet.
