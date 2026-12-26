# T159 — Import : cent cultures inconnues, la liste entière plus vite

**Constat (25 décembre, T139).** À l'étape « Valeurs », processeur ralenti ×4, 100 cultures inconnues : l'écran ne se fige plus (72 à 89 ms au lieu de 589 à 865) et la première ligne arrive en 146 à 258 ms, mais la liste complète met 1,5 à 1,7 s (0,9 à 1,2 s avant T139). « Continuer » attend la fin. Il reste des tâches au-delà de 50 ms ; des tranches de 3 au lieu de 6 n'y changent rien.

**Dépend de** : T139. Normal : aucune règle d'import ne change. **Périmètre** : `apps/web/src/ecrans/import/`, `apps/web/e2e/import.e2e.ts`.

**Piste** : chaque ligne porte toutes les cultures de la ferme dans sa liste déroulante. Ne remplir ces options qu'à l'ouverture de la liste ; avant, montrer le choix fait et les propositions.

## Critères d'acceptation

- [ ] Essai rouge d'abord, 100 valeurs inconnues, CPU ×4 : liste complète en moins de 1 s, aucune tâche au-delà de la borne actuelle de l'import.
- [ ] La liste s'ouvre avec toutes les cultures au premier tap, au clavier et au lecteur d'écran, sur iPhone comme sur Android.
- [x] Aucune borne relevée, aucun essai retiré.

## Résultat (26 décembre)

- **Mesure.** 100 cultures inconnues, CPU ×4 : sans les options des cultures, la liste arrive en 0,42 s au lieu de 1 s. Ce sont les 4 300 options qui coûtent, côté navigateur (style, mise en page) plus que côté React : les copier d'un modèle ne gagne presque rien.
- **Fait.** Les lignes sont dessinées par 10 au lieu de 6 : 0,55 à 0,79 s (médianes) au lieu de 0,88 à 1,10 s. Les listes restent remplies dès leur apparition ; la piste « remplir à l'ouverture » est écartée (peu sûre sur iPhone).
- **Tâches longues** : médiane le plus souvent à 0, des tâches isolées de 50 à 73 ms avant comme après ; sur une machine chargée, la médiane a dépassé 50 ms (52 à 57 ms) dans quelques séries.
- **Critère 2, pas vérifié sur appareil** : l'essai montre que chaque liste est complète dès son apparition, se choisit au clavier et expose toutes les cultures à l'accessibilité (Chromium). Ni iPhone (WebKit), ni Android réel, ni VoiceOver ou TalkBack essayés. La liste déroulante elle-même n'a pas changé.
- **Ticket ouvert (26 décembre, après relecture)** : la borne des tâches longues n'est pas tenue (médiane au-delà de 50 ms dans 3 séries sur 6 avec des tranches de 10, au calme), critère 1 décoché. Isoler chaque ligne (`contain: layout style paint`) ne gagne rien : 2 séries sur 6 à 10, 3 sur 6 à 8, 2 sur 6 à 6 (et 830 à 1 158 ms à 6). `content-visibility` est exclu par l'essai de T139 sur les champs. Reste à réduire le coût du rendu d'une tranche.
