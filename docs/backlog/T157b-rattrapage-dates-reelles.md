# T157b — Dates réelles : rattraper l'historique — critique

**Dépend de** : T157 en production. **À préciser** : accord de Théophane, et **une sauvegarde faite et vérifiée juste avant** (ses réglages manquent, étape 10 de `docs/mise-en-ligne.md`).

1. Une étape Node, qui appelle `occupationsReelles` : jamais la règle récrite en SQL.
2. Essai à blanc d'abord : nombre de séries et d'occupations, par sorte de changement. Les journaux des workflows sont publics : des nombres seulement, aucun nom ni identifiant.
3. Par ferme, rejouable, en petits lots. Ne touche ni les pérennes ni une valeur déjà posée.
4. Retour possible : la liste des lignes remplies est gardée ; les vider rend l'état d'avant.
5. À relancer après une restauration plus ancienne ; l'écrire dans `docs/mise-en-ligne.md`.
