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

## Décisions (2026-12-26, après relecture)

**Principe : prouver, ou demander.** La première version cherchait les tournures dangereuses, et en oubliait : la relecture a trouvé 668 réponses fausses écrites en silence. Un arrachage ne s'écrit maintenant en un tap que si trois choses sont vraies : chaque mot de sa partie de phrase est compris (`packages/core/src/dictee/arrachage-grammaire.ts`), le code trouve ce qu'elle désigne en terre, et la réponse de l'assistant est la même (`dicter/arrachage.ts`). Sinon la fiche s'ouvre sans rien de coché ; on touche ce qui est arraché, puis « Valider ».

**La grammaire** (« fini d'arracher » vaut « arraché » ; jour et lieu facultatifs partout, plusieurs objets reliés par « et » ou une virgule) :

| Forme | Exemple |
| --- | --- |
| « arraché » + les CULTURE | arraché les asperges ; arraché tous les rangs de kiwis |
| « arraché » + les CULTURE + rangs ou côté | arraché les asperges rangs 4 à 6 |
| « arraché » + rangs ou côté + de CULTURE | arraché les 3 rangs de droite d'asperges ; le rang 1 et le rang 2 d'asperges |
| « arraché » + les N rangs de CULTURE, s'il y en a N | arraché les 8 rangs d'asperges |
| les CULTURE + « (sont, tout) arrachés » | les kiwis, tout arraché ce matin |
| « tout arraché » + lieu, ou + les CULTURE | on a tout arraché en E1 |
| « arraché » + planches + zone | arraché la planche 3 en E1 |

- Une culture sans lieu dit n'est prise que si elle n'est que dans une zone. Plusieurs jours dits : chacun le sien, sinon le jour se demande.
- **Tout autre mot fait demander** : quantité, partie, reste, négation, doute, article non défini, mot inconnu, rang sans culture, « tout » sans lieu. Il n'y a pas de liste de mots interdits.
- **Un autre geste oublié par l'assistant ne se perd pas** : une fiche à remplir n'explique que ses propres mots (verbe, culture, planches, lieu, jour). « … et mis du soufre » reste à relire, même un rang touché.
- Sur une fiche à remplir, « Tout : 8 rangs » coche tout d'un tap.
- Une phrase lue de deux façons se demande aussi.
- Une culture dite et oubliée par l'assistant ouvre sa fiche, vide. Une culture inventée se retire.
- Une plantation ou une série se touchent dans la même fiche, même sans culture dite. Toute une plantation touchée s'annonce : « Toute la plantation : 8 rangs. »
- Le côté est compté par le code sur le plan ; des rangs pas placés se touchent.
- Les bancs : un cas par phrase ; les phrases qui se demandent sont dans `test/table-demandes.ts`, sans limite.
- **Comparer deux versions** : `scripts/comparer-dictee.sh <branche>` (4 minutes environ).

**Phrases en un tap avant, qui se touchent maintenant** : « arrachage des kiwis », « asperges arrachées, rangs 1 et 2 », « tomates E1 arrachées » (sans « les »), « arraché le reste des asperges », « enlevé les kiwis », et un côté quand les rangs ne sont pas placés sur le plan.

**Ce que « zéro » ne couvre pas** : dans une phrase qui arrache aussi, la récolte d'une série mal rendue (T183b).
