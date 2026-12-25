# T143d — Dicter l'irrigation, l'engrais, la serre, une observation, un travail — critique

**Dépend de** : T143b. Tests rouges déjà écrits : branche `ticket/T143d-saisies-terrain` (commit 6dc2e4db, `saisies-terrain.test.*` ; contrat `packages/core/src/outils/test/contrat-saisies.ts`).

1. Irrigation, engrais, fertirrigation, état de serre, observation, travail non prévu : préparés comme dans T143b, mêmes écritures que les formulaires.
2. Observation et travail non prévu n'ont pas de formulaire : la référence est `validerSaisie`. Travail non prévu : seulement un type connu.
3. Champ absent demandé, jamais deviné ; rien de dit ne disparaît sans être signalé.
