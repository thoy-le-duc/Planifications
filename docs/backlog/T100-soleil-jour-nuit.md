# T100 — Jumeau 3D : le vrai soleil, le jour et la nuit (chantier « jumeau 2.0 »)

## Objectif

La 3D suit le vrai soleil de la ferme : il se lève et se couche à la bonne heure et au bon endroit, et les ombres tombent comme dehors. Deux façons de regarder, comme Théophane l'a demandé le 2026-12-17 : **« Maintenant »** (l'heure réelle, en direct) et **un curseur d'heure** pour parcourir la journée.

## Dépend de

T28c (ferme à sa vraie place, origine du plan en latitude et longitude), T59 (déroulé de la saison).

## Périmètre

- `packages/core/src/soleil/` (nouveau) : position du soleil, pur, sans `Date` locale.
- `apps/web/src/ecrans/plan3d/` : lumières, ciel, réglage d'heure.
- `apps/web/e2e/` : test de la 3D au soleil, `apps/web/budget.json` si besoin (justifié).
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles métier

1. **Cœur** : `positionSoleil({ latitude, longitude, instantUtc })` renvoie la hauteur et l'azimut en degrés (algorithme NOAA ou équivalent publié, cité dans le code). `leverCoucher({ latitude, longitude, jour })` renvoie le lever et le coucher en UTC, ou « jour polaire » / « nuit polaire ». L'heure de Paris s'obtient par une table des changements d'heure (dernier dimanche de mars et d'octobre), sans fuseau du système.
2. **Exemples** (latitude 44° N, longitude 1,5° E) :
   - au midi solaire du 21 juin 2026, hauteur 69,4° ± 0,5°, azimut 180° ± 1° ;
   - au midi solaire du 21 décembre 2026, hauteur 22,6° ± 0,5° ;
   - durée du jour le 21 juin 2026 : 15 h 26 ± 10 min ; le 21 décembre : 8 h 57 ± 10 min ;
   - à l'équinoxe (20 mars 2026), le lever est à l'est (azimut 90° ± 2°).
3. **Lumière de la scène** : la lumière directionnelle vient de la position du soleil, avec une intensité et une teinte qui suivent sa hauteur (chaude au lever et au coucher, blanche à midi). Sous l'horizon, c'est la nuit : lumière bleutée faible. **La nuit, la ferme reste lisible** : les planches, les serres et les étiquettes restent distinguables (contraste vérifié par test sur les couleurs calculées).
4. **Ciel** : un dégradé qui suit l'heure (jour, aube et crépuscule, nuit). Pas de texture lourde.
5. **Mode « Maintenant »** (par défaut) : l'heure réelle, mise à jour chaque minute, sans rendu continu inutile (la scène ne se redessine que si la lumière change).
6. **Curseur d'heure** : de 0 h à 24 h par pas de 15 minutes, à côté du choix de la semaine. Le déroulé de la saison (T59) garde la même heure d'un jour à l'autre.
7. **Ombres** : les serres et les bâtiments portent leur ombre sur le sol en qualité « Belle » (T101). En qualité « Champ », pas d'ombre portée : seulement la direction de la lumière.

## Critères d'acceptation

- [ ] Tests du cœur pour chaque exemple de la règle 2, et pour les deux changements d'heure de 2026.
- [ ] Test : à minuit, les couleurs de nuit gardent un contraste d'au moins 3:1 entre une planche et le sol.
- [ ] Test e2e : « Maintenant » puis le curseur à 6 h, 12 h et 21 h changent la lumière sans tâche longue de plus de 50 ms.
- [ ] Le temps d'ouverture de la vue 3D et la fluidité mesurée (T29b, T37b) ne régressent pas.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

La photo aérienne au sol et les niveaux de qualité (T101), les serres détaillées (T102), les lumières de nuit des équipements (T103), la météo.
