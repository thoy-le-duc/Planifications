# T159 — Import : cent cultures inconnues, la liste entière plus vite

**Constat (25 décembre, T139).** À l'étape « Valeurs », processeur ralenti ×4, 100 cultures inconnues : l'écran ne se fige plus (72 à 89 ms au lieu de 589 à 865) et la première ligne arrive en 146 à 258 ms, mais la liste complète met 1,5 à 1,7 s (0,9 à 1,2 s avant T139). « Continuer » attend la fin. Il reste des tâches au-delà de 50 ms ; des tranches de 3 au lieu de 6 n'y changent rien.

**Dépend de** : T139. Normal : aucune règle d'import ne change. **Périmètre** : `apps/web/src/ecrans/import/`, `apps/web/e2e/import.e2e.ts`.

**Piste** : chaque ligne porte toutes les cultures de la ferme dans sa liste déroulante. Ne remplir ces options qu'à l'ouverture de la liste ; avant, montrer le choix fait et les propositions.

## Critères d'acceptation

- [ ] Essai rouge d'abord, 100 valeurs inconnues, CPU ×4 : liste complète en moins de 1 s, aucune tâche au-delà de la borne actuelle de l'import.
- [ ] La liste s'ouvre avec toutes les cultures au premier tap, au clavier et au lecteur d'écran, sur iPhone comme sur Android.
- [ ] Aucune borne relevée, aucun essai retiré.
