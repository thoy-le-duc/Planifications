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

## Critères d'acceptation

- [ ] Tests rouges d'abord : entrée, sortie, annulation, correction, deux téléphones hors ligne, autre ferme.
- [ ] Une ferme qui ne tient pas de stock ne voit rien changer.
- [ ] Dans l'export complet.
