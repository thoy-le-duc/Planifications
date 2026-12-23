# T129 — Les travaux de la semaine se calculent plus vite

**Pourquoi.** Le test « 3 000 séries avec 6 travaux prévus chacune : moins de 60 ms » (`packages/core/src/planification/travaux.test.ts`) échoue par moments en CI (63 à 65 ms) et ici aussi (médianes de 55 à 68 ms). Le code est au ras de la limite : `main` devient rouge sans raison et chaque relance coûte du temps. « Aujourd'hui » passe aussi par ce calcul.

**Objectif.** Accélérer `semainier` et ce qu'il appelle, sans changer un seul résultat.

## Critères d'acceptation

1. Sur ce même essai, la médiane passe sous **40 ms** sur la machine de travail (trois lancements de suite, chiffres avant/après dans la PR).
2. La limite de 60 ms du test ne bouge pas, aucun test n'est modifié ni affaibli.
3. Un test compare l'ancien et le nouveau résultat sur des cas variés : répétitions tous les 1, 3 et 7 jours, plafond d'occurrences, retards, travaux déjà faits, passage d'année, semaine 53.
4. Aucune mémoire partagée entre deux appels qui pourrait rendre un résultat périmé.

## Périmètre

`packages/core/src/planification/semainier.ts`, `travaux.ts`, leurs tests, et le calcul de dates s'il est en cause (mesurer avant de toucher).
