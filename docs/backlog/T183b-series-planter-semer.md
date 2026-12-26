# T183b — Récolter une série, planter, semer : seulement ce que la phrase dit

**Constat (26 décembre, T182 et T183).** Pour une série, le lieu et la culture rendus par l'assistant ne sont pas relus dans la phrase. Vérifié sur la ferme d'essai (tomates en E1, planches 1 et 2), en un tap, sans avertissement :

| Phrase | L'assistant rend | L'appli écrit |
| --- | --- | --- |
| « récolté 3 kilos de tomates » | tomates, E1, planche 2 | 3 kg de tomates sur P2 |
| « récolté 3 kilos en E1 » | tomates, E1 | 3 kg de tomates sur P1 et P2 |
| « récolté 3 kilos de tomates en E1 planche 1 » | tomates, E1, **planche 2** | 3 kg de tomates sur P2 |
| « récolté 3 kilos de **radis** en E1 » | **tomates**, E1 | 3 kg de tomates sur P1 et P2 |

La planche décide du délai avant récolte : une récolte notée sur la mauvaise planche peut taire l'alerte.

**Dépend de** : T183. **Critique** : écrit une récolte (stock, délai avant récolte). **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/dictee/`.

## Découpage et choix (chef d'équipe, 26 décembre)

- **Cette livraison : la récolte des séries**, et les gestes rendus à tort en récolte. **T183c, ensuite : planter et semer** (aucun banc n'existe), et les gestes de serre.
- **Même principe que T183** : le code déduit de la phrase la culture, le lieu, la quantité, l'unité et le jour. Un tap seulement si la réponse de l'assistant est égale à cette déduction. Sinon la fiche s'ouvre et dit ce qui ne va pas.
- **Différence avec l'arrachage** : on récolte tous les jours. Quand la phrase est comprise mais que l'assistant s'est trompé, la fiche se remplit avec ce que dit la phrase, l'écart est annoncé, et un tap de confirmation suffit. Quand la phrase est floue, rien n'est coché.
- Le délai avant récolte se juge toujours sur les planches réellement écrites.

## Règles

1. La récolte d'une série suit la règle de T182 et T183 : culture, variété, quantité, unité, zone et planches ne sont gardées que si la phrase les dit ; chaque mot est expliqué, ou bloque.
2. Une seule culture possible : elle est prise et montrée. Plusieurs : l'appli demande.
3. Planter et semer : de même pour la culture, la variété, la zone, les planches et le nombre de plants. À mesurer d'abord : aucun banc n'existe pour eux.
4. Une phrase juste reste en un tap : `phrases-ordinaires.test.ts` ne perd aucune phrase.

## Ce qu'on sait déjà

- **80 erreurs muettes**, sur les six phrases de série de `test/table-recoltes.ts` (`PLAFOND_SERIES`) :
  - planche changée, ajoutée ou oubliée (« planche 1 » s'écrit sur P2, ou sur P1 et P2) ;
  - culture oubliée ou changée, avec son lieu : l'appli écrit ce qui pousse là ;
  - quantité ou unité changée quand elle se compte (« 6 bottes » s'écrit 60, ou en pièces) : seuls les kilos sont relus ;
  - récolte inventée en plus, ou oubliée quand elle se compte en bottes.
- **La règle des pérennes ne s'étend pas telle quelle** : essai du relecteur de T182, 36 réponses fausses sur 414 passent encore, et 16 tests cassent, dont beaucoup dictent une phrase factice (« ma phrase ») : à réécrire avec de vraies phrases.
- **De quoi partir** : pour l'arrachage, T183 a changé de principe (une petite grammaire où chaque mot a son sens, sinon demander) après 668 erreurs trouvées en relecture sur l'approche inverse. Récolter est plus fréquent et moins grave : à trancher, la même grammaire (`arrachage-grammaire.ts`) élargie aux quantités, ou la relecture mot à mot de T182. `planchesNommees` arrive pour toute récolte depuis T182.
- **Dans une phrase qui arrache aussi**, la récolte d'une série mal rendue n'est relue que mot à mot : même trou que seule. Exemple hors arrachage : « enlevé les feuilles des tomates en E1 », rendu 2 kilos de tomates, s'écrit.
- **Un geste sans récolte rendu en récolte** : « ramené le tracteur », rendu 5 kilos de tomates en E1, s'écrit.
- **Deux jours pour une récolte** : « ramassé 12 kilos de kiwis lundi et mardi », rendu lundi, s'écrit lundi sans question.
- **Deux gestes de serre, un seul jour dit** : « fermé les portes de la serre E et hier coupé le chauffage de la serre E » met les deux à la même date.
- **« Arraché 5 kilos de carottes au jardin »** est une récolte : l'appli demande un tap de trop.
- **Un arrachage de série avant la semaine prévue** (« arraché les carottes », encore en récolte au plan) bloque et renvoie vers Planches, qui sait déjà le noter : la voix pourrait le faire aussi.
- **Phrases justes qui demandent encore un geste** : « sur le dernier rang » (dépend du sens du champ), « les asperges ont donné 30 kilos » (« on a donné 30 kilos » est un don), « environ 30 kilos », « 40 kilos au total ».

## Critères d'acceptation

- [x] Tests rouges d'abord : les quatre lignes du tableau, et un banc de 171 phrases. Planter et semer : **T183c**.
- [x] `PLAFOND_SERIES` de 80 à 0.
- [x] Aucune récolte écrite sans l'alerte de sa vraie planche.
- [x] `scripts/comparer-dictee.sh origin/main` : aucune phrase n'écrit plus faux, aucune phrase ordinaire ni de terrain perdue.

## Décisions (26 décembre)

**La règle** : la phrase décide, l'assistant ne sert plus qu'à reconnaître le geste.

| La phrase | L'assistant | L'écran |
| --- | --- | --- |
| comprise en entier | pareil | un tap |
| comprise en entier | autre chose | la ligne suit la phrase et dit ce que l'assistant avait compris ; « Valider » confirme |
| un mot pas compris, ou plusieurs cultures possibles | peu importe | rien de coché : on choisit la culture dans une liste, et on relit le mot |

- **Une récolte** : une quantité, et au plus une culture, une zone, des planches et un jour, dans n'importe quel ordre (`packages/core/src/dictee/recolte-grammaire.ts`). Plusieurs récoltes : chacune sa quantité.
- **« Tomates planche 1 »** sans zone : un tap si une seule planche 1 porte des tomates.
- **Les nombres** se lisent comme on les dit (`packages/core/src/dictee/nombres.ts`), pour toute la dictée : « vingt et un », « quatre-vingt-dix-sept », « deux cent trente », « deux et demi ». « Dix douze », « deux-trois », « trente quarante » ne sont pas des nombres : on demande. Pour une récolte, « 1.500 », « 1 200 » (la planche 1, et 200 ?) et plus de 10 000 se demandent aussi.
- **Seule la quantité diffère** (« 9 » dit, « 90 » compris) : deux boutons, rien de choisi. La transcription peut avoir tort.
- **Les mots de tous les jours**, liste fermée : haricots verts, tomates cerises, grappe ou anciennes, carottes nouvelles ; acceptés si aucune culture, variété ou zone de la ferme ne porte ce mot. « Salade » : la seule en place dans toute la ferme, et la ligne le dit ; laitue, scarole, chicorée, roquette, mâche, mesclun et les autres Astéracées comptent, sauf artichaut, topinambour, salsifis et tournesol.
- **Un seul choix possible** : un bouton, qui explique aussi « environ », « à peu près », « presque », « une bonne ». Tout autre mot (« jeté », « pour le voisin ») reste à relire ; une négation, « si » ou « va récolter » demandent « C'est fait ? ».
- **« 30 salades »** : en pièces si l'unité de récolte de la culture est la pièce ; sinon l'unité se demande.
- **« Récolter 5 kilos », « récolte 5 kilos »** : la ligne est remplie, et l'appli demande « C'est fait ? ».
- **Un jour dit au milieu de deux récoltes** : le jour de l'autre se demande.
- **Un geste oublié par l'assistant** (« … et taillé ») bloque : ses mots restent à relire.
- **« Traité les tomates de E1…, puis récolté 5 kg »** : un tap si une seule culture est dite et que l'assistant l'a comprise ainsi ; sinon demandé.
- **Les pérennes** gardent la règle de T182 : 20 de ses tests d'écran demandent qu'une réponse fausse bloque. À trancher dans T183c.

**Une phrase juste qui passait en un tap et se demande maintenant** : « une douzaine de salades », et une correction en parlant (« à la serre 1, enfin au jardin »).
