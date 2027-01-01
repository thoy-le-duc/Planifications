# T183c — Planter et semer : seulement ce que la phrase dit

**Constat (26 décembre, T183b).** Arrachage (T183) et récolte des séries (T183b) suivent la phrase. Planter et semer, non : la culture, la variété, la zone, les planches et le nombre de plants rendus par l'assistant ne sont pas relus en entier, et aucun banc ne le mesure.

**Dépend de** : T183b. **Critique** : écrit une série ou une plantation au plan. **Périmètre** : `apps/web/src/ecrans/dicter/`, `packages/core/src/dictee/`.

## Règles

1. **Même principe** : une grammaire où chaque mot a son sens, sinon demander. Partir de `packages/core/src/dictee/morceaux.ts` (cultures, zones, planches, côtés) et de `recolte-grammaire.ts`.
2. Comprise et égale à l'assistant : un tap. Comprise et différente : la ligne suit la phrase, l'écart est annoncé, « Valider » confirme. Pas comprise : rien de coché, jamais une impasse.
3. **Mesurer d'abord** : un banc de phrases pour planter et semer, avec les mêmes altérations que `test/table-recoltes-series.ts`, et leur ligne au comparateur.
4. Le nombre de plants, la pépinière et « à venir » gardent leurs questions d'aujourd'hui (T144).

## À corriger en premier

- **« Arrosé la vanne vingt et un » est lu vanne 20** (faux, déjà sur `main`) : une vanne dite en mots se lit avec la grammaire des nombres (`packages/core/src/dictee/nombres.ts`), ou se demande.

Le reste (prénoms, nombres ambigus, mots de récolte, gestes de serre, pérennes) est dans T183d.

## Critères d'acceptation

- [x] Tests rouges d'abord : un banc pour planter et semer, zéro erreur muette.
- [x] Une phrase claire reste en un tap ; `phrases-ordinaires.test.ts` ne perd rien.
- [x] `scripts/comparer-dictee.sh origin/main` : aucune phrase n'écrit plus faux.
