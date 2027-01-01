# T183d — Dicter : restes de T183b, et gestes de serre

**Découpé de T183c le 1er janvier 2027.** **Dépend de** : T183c. **Critique** : écrit des récoltes et des traitements. **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/dictee/`.

## En premier : contre-relecture de T183c (1er janvier)

Rien ne s'écrit sans toucher, sauf 5 et 6, qui font déjà ainsi avant T183c. Assistant : tomate E1 P3, sauf mention.

1. **Un seul bouton, celui que la suite contredit** : « planté des tomates en E1 planche 3. Erreur, planche 4. » (ou « Attends, », « Je corrige, », « Pas la planche 3. », « Annule. ») ne propose que P3. Un bouton seul n'est permis que si la suite ne dit ni planche, ni jour, ni « pas », ni annulation (`REPREND`, `plantation-phrase.ts`).
2. **Le jour dit ensuite** : « … planche 3. C'était hier. » ne propose qu'aujourd'hui.
3. « repiqué des salades en godets à la serre 1, euh, au jardin planche 2 » : les boutons écrivent en place sans demander pépinière ou en place.
4. « repiqué des tomates en godets en E1 planche 3 » : « semé en pépinière » mène à « itinéraire manquant ». Ne proposer que les modes de la culture.
5. « planté des salades au jardin, combien de mètres ? » écrit les quatre planches, après les avoir annoncées.
6. « planté des fraises planche 1 du tunnel 2 ce matin, il faut le faire » s'écrit fait.
7. Phrases courantes devenues questions sans bouton : « planche 1 à 3 », « planches 1 à trois », « planche 3, avec Jules », « les 40 tomates plantées en E1 planche 3 ».
8. L'assistant rend « Serre à légumes E » avec une autre planche : la ligne suit la phrase, mais l'écart n'est pas annoncé.

## À reprendre de T183b

- **« Jules a récolté 5 kilos »** se demande. Les salariés notent aussi : reconnaître les prénoms de l'équipe de la ferme.
- **« 1 200 kilos »** et **« un kilo cinq »** se demandent : justes, mais lisibles de deux façons aujourd'hui.
- **« 100 200 litres par hectare »** est lu 100 200, dans un traitement.
- **Deux récoltes dont une seule est datée** (« 5 kilos de tomates hier et 3 kilos de carottes ») : le jour de l'autre se demande ; à revoir selon l'usage.

- **Deux gestes de serre, un seul jour dit** : « fermé les portes de la serre E et hier coupé le chauffage de la serre E » met les deux à la même date.
- **« Arraché 5 kilos de carottes au jardin »** est une récolte : l'appli demande encore.
- **Un arrachage de série avant la semaine prévue** bloque et renvoie vers Planches, qui sait le noter.
- **Des mots justes, pas encore compris dans une récolte**, qui demandent un choix et une relecture : « une douzaine », « les haricots ont donné », « pour le magasin », « trois kilos cinq », « à la fraîche », « toutes les », « haricots » quand la culture s'appelle « Haricot vert », « fini de récolter ». À choisir selon ce que Théophane dit vraiment.

- **De T183c** : « une douzaine », « pour le magasin », « non, planche 2 », « mis les tomates en terre » demandent un geste de plus. « Planche vingt et un » est à vérifier pour les gestes de terrain. Un repiquage en pépinière n'a pas d'étape à lui : il se date comme un semis.

## À trancher

- **Les pérennes suivent encore la règle de T182** : une réponse fausse de l'assistant bloque au lieu de suivre la phrase. L'essai avec la règle de T183b ne laisse passer aucune récolte fausse dans le banc, mais 20 tests d'écran de T182 demandent justement ce blocage. Les réécrire donnerait une seule règle partout, et un geste de moins sur les asperges.

## Critères d'acceptation

- [ ] Tests rouges d'abord, zéro erreur muette au banc.
- [ ] `phrases-ordinaires.test.ts` ne perd rien ; `scripts/comparer-dictee.sh origin/main` : aucune phrase n'écrit plus faux.
