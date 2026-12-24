# T139 — Import d'une ferme complète : une tâche trop longue, parfois

**Constat (24 décembre).** `apps/web/e2e/import.e2e.ts:315` (ferme complète, CPU ×4) a rougi deux fois en CI dans la matinée, dont une sur le commit des seuls tests rouges de T130, sans code nouveau : « plus haute valeur 80 ms, au-delà de 75 ms (1,5 × 50 ms) ». La médiane passe, un essai isolé dépasse. L'écran se fige alors un instant pendant l'import, et la CI rougit au hasard.

**Dépend de** : rien. Normal : aucun schéma ni règle d'import ne change.

## Critères d'acceptation

1. Profil : ce que fait la tâche la plus longue de l'import, chiffré.
2. Elle est découpée dans l'appli (modèle : l'export, `lignesRegistrePhytoParPaquets`), même résultat d'import à la ligne près.
3. 20 passages de suite, CPU ×4, sous la borne actuelle. Aucune borne relevée, aucun essai retiré.
