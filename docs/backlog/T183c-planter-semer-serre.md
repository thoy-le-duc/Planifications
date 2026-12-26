# T183c — Planter, semer, gestes de serre : seulement ce que la phrase dit

**Constat (26 décembre, T183b).** Arrachage (T183) et récolte des séries (T183b) suivent la phrase. Planter et semer, non : la culture, la variété, la zone, les planches et le nombre de plants rendus par l'assistant ne sont pas relus en entier, et aucun banc ne le mesure.

**Dépend de** : T183b. **Critique** : écrit une série ou une plantation au plan. **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/dictee/`.

## Règles

1. **Même principe** : une grammaire où chaque mot a son sens, sinon demander. Partir de `packages/core/src/dictee/morceaux.ts` (cultures, zones, planches, côtés) et de `recolte-grammaire.ts`.
2. Comprise et égale à l'assistant : un tap. Comprise et différente : la ligne suit la phrase, l'écart est annoncé, « Valider » confirme. Pas comprise : rien de coché, jamais une impasse.
3. **Mesurer d'abord** : un banc de phrases pour planter et semer, avec les mêmes altérations que `test/table-recoltes-series.ts`, et leur ligne au comparateur.
4. Le nombre de plants, la pépinière et « à venir » gardent leurs questions d'aujourd'hui (T144).

## À corriger en premier

- **« Arrosé la vanne vingt et un » est lu vanne 20** (faux, déjà sur `main`) : une vanne dite en mots se lit avec la grammaire des nombres (`packages/core/src/dictee/nombres.ts`), ou se demande.

## À reprendre de T183b

- **« Jules a récolté 5 kilos »** se demande. Les salariés notent aussi : reconnaître les prénoms de l'équipe de la ferme.
- **« 1 200 kilos »** et **« un kilo cinq »** se demandent : justes, mais lisibles de deux façons aujourd'hui.
- **« 100 200 litres par hectare »** est lu 100 200, dans un traitement.
- **Deux récoltes dont une seule est datée** (« 5 kilos de tomates hier et 3 kilos de carottes ») : le jour de l'autre se demande ; à revoir selon l'usage.

- **Deux gestes de serre, un seul jour dit** : « fermé les portes de la serre E et hier coupé le chauffage de la serre E » met les deux à la même date.
- **« Arraché 5 kilos de carottes au jardin »** est une récolte : l'appli demande encore.
- **Un arrachage de série avant la semaine prévue** bloque et renvoie vers Planches, qui sait le noter.
- **Des mots justes, pas encore compris dans une récolte**, qui demandent un choix et une relecture : « une douzaine », « les haricots ont donné », « pour le magasin », « trois kilos cinq », « à la fraîche », « toutes les », « haricots » quand la culture s'appelle « Haricot vert », « fini de récolter ». À choisir selon ce que Théophane dit vraiment.

## À trancher

- **Les pérennes suivent encore la règle de T182** : une réponse fausse de l'assistant bloque au lieu de suivre la phrase. L'essai avec la règle de T183b ne laisse passer aucune récolte fausse dans le banc, mais 20 tests d'écran de T182 demandent justement ce blocage. Les réécrire donnerait une seule règle partout, et un geste de moins sur les asperges.

## Critères d'acceptation

- [ ] Tests rouges d'abord : un banc pour planter et semer, zéro erreur muette.
- [ ] Une phrase claire reste en un tap ; `phrases-ordinaires.test.ts` ne perd rien.
- [ ] `scripts/comparer-dictee.sh origin/main` : aucune phrase n'écrit plus faux.
