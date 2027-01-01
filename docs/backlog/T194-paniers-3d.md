# T194 — Dans la 3D, l'ouvrier voit ce qu'il a à faire

**Demande de Théophane (1er janvier 2027)** : « Les ouvriers, il faut qu'ils puissent voir la ferme un peu en 3D pareil. Moi, j'imagine des petits paniers, s'ils ont ordre de récolter sur telle parcelle. Comme dans le petit jeu vidéo Farm. »

**Constat.** Un ouvrier voit déjà ses travaux numérotés dans la 3D (T37, T60). Il manque le dessin qui dit quoi faire sans lire.

**Dépend de** : T148 (« Fait » depuis la 3D). Normal : affichage. **Périmètre** : `apps/web/src/ecrans/plan3d/`.

## Règles

1. Un objet par sorte de travail, posé sur la planche : **panier** pour récolter, puis sécateur, plant, binette, pulvérisateur. Les autres travaux gardent leur numéro.
2. Toucher le panier ouvre la planche avec « Récolte » et « Fait » (T148). Fait : le panier se remplit, puis disparaît.
3. Le numéro d'ordre reste visible ; le dessin ne remplace jamais le texte pour un lecteur d'écran.
4. Lisible de loin, au soleil, et de nuit ; 44 px au moins au toucher.
5. Le morceau 3D n'a qu'environ 1 Kio de marge : alléger d'abord s'il le faut, aucun plafond relevé.

## Critères d'acceptation

- [ ] Tests rouges d'abord ; e2e au téléphone, en compte `equipier`.
- [ ] Maquette montrée à Théophane avant le code.
- [ ] Bornes de fluidité inchangées.
