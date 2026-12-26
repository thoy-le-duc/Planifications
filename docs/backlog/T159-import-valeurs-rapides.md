# T159 — Import : cent cultures inconnues, la liste entière plus vite

**Constat (25 décembre, T139).** À l'étape « Valeurs », processeur ralenti ×4, 100 cultures inconnues : l'écran ne se fige plus (72 à 89 ms au lieu de 589 à 865) et la première ligne arrive en 146 à 258 ms, mais la liste complète met 1,5 à 1,7 s (0,9 à 1,2 s avant T139). « Continuer » attend la fin. Il reste des tâches au-delà de 50 ms ; des tranches de 3 au lieu de 6 n'y changent rien.

**Dépend de** : T139. Normal : aucune règle d'import ne change. **Périmètre** : `apps/web/src/ecrans/import/`, `apps/web/e2e/import.e2e.ts`.

**Piste** : chaque ligne porte toutes les cultures de la ferme dans sa liste déroulante. Ne remplir ces options qu'à l'ouverture de la liste ; avant, montrer le choix fait et les propositions.

## Critères d'acceptation

- [ ] Essai rouge d'abord, 100 valeurs inconnues, CPU ×4 : liste complète en moins de 1 s, aucune tâche au-delà de la borne actuelle de l'import.
- [ ] La liste s'ouvre avec toutes les cultures au premier tap, au clavier et au lecteur d'écran, sur iPhone comme sur Android.
- [ ] Aucune borne relevée, aucun essai retiré.

## Essai du 26 décembre : pas fusionné

Travail sur la branche `ticket/T159-import-valeurs-rapides` (sans PR). `main` n'a pas changé.

- **Mesure** (CPU ×4, 100 cultures inconnues) : la liste complète met 0,42 s sans les options des cultures, environ 1 s avec. Les 4 300 options coûtent surtout côté navigateur (style, mise en page) ; les copier d'un modèle ne gagne presque rien.
- **Lignes dessinées par 10 au lieu de 6** : 0,64 à 0,76 s, mais la médiane des tâches longues passe 50 ms dans 3 séries sur 6, au calme. Le gain de vitesse se paie en à-coups : refusé, la borne ne bouge pas.
- **Isoler chaque ligne** (`contain: layout style paint`) : aucun gain net, médiane au-delà de 50 ms dans 2 séries sur 6 par 10, 3 sur 6 par 8, 2 sur 6 par 6. `content-visibility` est interdit par un essai de T139.
- **Piste du ticket écartée** : remplir un `<select>` à son ouverture n'est pas sûr sur iPhone.
- **Reste à essayer** : moins d'éléments par ligne, par exemple un bouton qui ouvre une seule liste de cultures partagée. Le premier tap montre alors tout, sans dépendre du `<select>` natif.
- **À reprendre de la branche** : l'essai de durée, le diagnostic d'une liste incomplète, et `tranches-valeurs.test.tsx` (« Continuer » bloqué, « Retour » pendant le dessin).
