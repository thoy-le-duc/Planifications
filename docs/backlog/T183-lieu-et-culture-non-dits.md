# T183 — Une récolte de série ne garde que ce que la phrase dit

**Constat (26 décembre, en faisant T182).** Pour une série, le lieu et la culture rendus par l'assistant ne sont pas relus dans la phrase. Vérifié sur la ferme d'essai (tomates en E1, planches 1 et 2), en un tap, sans avertissement :

| Phrase | L'assistant rend | L'appli écrit |
| --- | --- | --- |
| « récolté 3 kilos de tomates » | tomates, E1, planche 2 | 3 kg de tomates sur P2 |
| « récolté 3 kilos en E1 » | tomates, E1 | 3 kg de tomates sur P1 et P2 |
| « récolté 3 kilos de tomates en E1 planche 1 » | tomates, E1, **planche 2** | 3 kg de tomates sur P2 |
| « récolté 3 kilos de **radis** en E1 » | **tomates**, E1 | 3 kg de tomates sur P1 et P2 |

La planche décide du délai avant récolte : une récolte notée sur la mauvaise planche peut taire l'alerte.

**Dépend de** : T182. **Critique** : écrit une récolte (stock, délai avant récolte). **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/dictee/`.

## Découpage (chef d'équipe, 26 décembre)

- **T183, cette livraison : l'arrachage** (règles 1, 3 et 4 appliquées à arracher, et `PLAFOND_ARRACHAGES` à 0). **Livrée**. C'est l'erreur la plus grave : une plantation entière en un tap.
- **T183b, juste après : la récolte des séries**, planter, semer, et le reste de la liste.
- Règle 2, tranchée : une seule culture possible, elle est prise et montrée ; plusieurs, l'appli demande.
- **Toute la plantation** : arracher tous les rangs demande que la phrase le dise (« arraché les asperges », « toutes », « tout »), et l'écran l'annonce en toutes lettres avec le nombre de rangs, avant « Valider ».
- **Preuve demandée à la relecture** : la comparaison systématique avec `main` faite pour T182, sans aucune phrase « pire » qui écrit faux.

## Règles

1. La récolte d'une série suit les règles de T182 (`recolte.ts`) : culture, variété, quantité, unité, zone et planches ne sont gardées que si la phrase les dit ; chaque mot est expliqué ou bloque.
2. Un lieu pas dit se demande. À trancher : une seule série de cette culture en place, la prendre et la montrer, comme une pérenne ?
3. Une phrase juste reste en un tap : la table `phrases-ordinaires.test.ts` ne perd aucune phrase.
4. Regarder aussi planter, semer et arracher : l'assistant peut-il y ajouter une planche ou une culture ?

## Ce qu'on sait déjà (relecture de T182)

- **La règle des pérennes ne s'étend pas telle quelle.** Essai du relecteur, sur toutes les récoltes : 36 réponses fausses passent encore sur 414, et 16 tests cassent, dont beaucoup dictent une phrase factice (« ma phrase ») : à réécrire avec une vraie phrase.
- Il faut aussi `planchesNommees` (le serveur l'envoie pour toute récolte depuis T182) et la relecture mot à mot de `ecartsDe` (`dicter/traitement.ts`), qui ne lit aujourd'hui une récolte que si une pérenne est en jeu.
- **Arracher aussi** : « arraché le rang 1 d'asperges », rang oublié par le modèle, arrache les 8 rangs en un tap. À traiter en premier : une plantation entière. Le banc en compte 103, sur trois phrases d'arrachage :
  - rang, planche ou côté changé (« le rang 4 » arrache A-05, ou les trois de droite) ;
  - rang oublié, ou zone entière rendue : toute la plantation ;
  - culture changée : « le rang 4 d'asperges » arrache K-04 ;
  - lieu inventé (« arraché les kiwis » n'en arrache qu'un rang).
  Un arrachage rendu comme une récolte ou un désherbage est déjà bloqué. À ajouter au banc : l'arrachage changé dans une phrase qui récolte aussi.
- **Les 80 erreurs muettes du banc**, sur les six phrases de série de `test/table-recoltes.ts` :
  - planche changée, ajoutée ou oubliée (« planche 1 » s'écrit sur P2, ou sur P1 et P2) ;
  - culture oubliée ou changée, avec son lieu : l'appli écrit ce qui pousse là (« tomates en E1 », rendu sans culture au tunnel 2, écrit des fraises) ;
  - quantité ou unité changée quand elle se compte (« 6 bottes » s'écrit 60, ou en pièces) : seuls les kilos sont relus ;
  - récolte inventée en plus, ou oubliée quand elle se compte en bottes.

- **Deux jours pour une récolte** : « ramassé 12 kilos de kiwis lundi et mardi », rendu lundi, s'écrit lundi sans question.
- **Un geste sans récolte rendu en récolte** : « ramené le tracteur », rendu 5 kilos de tomates en E1, s'écrit.
- **Deux gestes de serre, un seul jour dit** (déjà sur `main`) : « fermé les portes de la serre E et hier coupé le chauffage de la serre E » met les deux à la même date.
- **Phrases justes qui demandent encore un geste** : « sur le dernier rang » (lequel est le dernier dépend du sens du champ), « les asperges ont donné 30 kilos » (« on a donné 30 kilos » est un don), « environ 30 kilos », « 40 kilos au total ».

## Critères d'acceptation

- [x] Tests rouges d'abord : l'arrachage au rang oublié (les quatre lignes du tableau : T183b).
- [x] `PLAFOND_ARRACHAGES` de 103 à 0 ; banc d'arrachage (51 phrases, 8 204 réponses fausses) : 949 erreurs muettes à 0.
- [x] Une phrase juste de série s'arrache en un tap ; aucune phrase ordinaire perdue.
- [x] Comparaison systématique avec la version d'avant : aucune phrase n'écrit plus faux.
- [ ] `PLAFOND_SERIES` de 80 à 0, et l'alerte de la vraie planche : **T183b**.

## Décisions (2026-12-26)

- **Une seule règle, pérenne ou série** (`dicter/arrachage.ts`) : pour chaque culture dite arrachée, le code lit dans sa partie de phrase les rangs, le côté, la zone et le jour, cherche ce qui y est en terre, et compare avec les lignes. Différent : l'écran dit ce que la phrase dit, et « Valider » attend.
- **Un arrachage de série est le geste « arracher »** (`gesteDuTravail`), plus un travail parmi d'autres. C'est ce qui bloquait 7 phrases justes, et mélangeait « désherbé les carottes et arraché les salades ».
- **Toute la culture** : « les asperges », « toutes », « tout », « les 4 rangs » quand il y en a quatre. « Des asperges », « un rang de kiwis », « un pied de kiwi » se demandent. L'écran annonce « Toute la plantation : 8 rangs. » en évidence.
- **« On a tout arraché en E1 »** : une ligne par culture en place. Une culture que le plan ne prévoit pas encore d'arracher est montrée et bloque, avec où la noter (Planches, « Arraché ? »).
- **Le code complète quand la phrase suffit** : « arraché les radis » sans lieu, une seule série possible ; une série rendue comme une pérenne ; « du rang 1 au rang 4 ».
- **« Enlevé », « retiré »** : l'écran demande si c'est un arrachage, un tap. Pas de liste de verbes à tenir.
- « Pas arraché », « il faut arracher », « arracher les kiwis » : jamais noté comme fait sans le confirmer, quoi que rende l'assistant.
- **Comparer deux versions** : `scripts/comparer-dictee.sh <branche>` rejoue tous les bancs avec le code d'ici et celui d'avant (environ 3 minutes), et échoue si une phrase écrit plus faux.

**Phrases qui demandent un geste** : les 10 du banc (deux cultures possibles, « dernier rang », « des », « quelques », « sauf », pas encore fait, « ou », un second rang sans sa culture), et « les asperges et les kiwis rang 1 » (le rang des deux ?).

**Ce que « zéro » ne couvre pas** : les phrases que les bancs n'ont pas, et, dans une phrase qui arrache aussi, la récolte d'une série mal rendue (T183b).
