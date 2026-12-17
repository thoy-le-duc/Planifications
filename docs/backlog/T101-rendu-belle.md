# T101 — Jumeau 3D : un rendu « jeu vidéo propre », qualités « Champ » et « Belle » (chantier « jumeau 2.0 »)

## Objectif

Théophane trouve la 3D « dégueulasse » (2026-12-17). Il veut un style **« jeu vidéo propre »** : lisible, coloré, net, à la façon des jeux de gestion de ferme modernes, et **pas de photo aérienne au sol** (décision du 2026-12-17). Deux niveaux de qualité : **« Champ »** (téléphone moyen) et **« Belle »** (ordinateur ou bon téléphone).

## Dépend de

T100 (soleil), T108 (structure des serres).

## Périmètre

- `apps/web/src/ecrans/plan3d/` : sol, matériaux, palette, ombres, choix de qualité.
- `apps/web/e2e/`, `apps/web/budget.json` (relèvement justifié dans la PR).
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Direction artistique** : couleurs franches mais douces (palette « jeu de ferme » : herbe vert tendre, terre brun chaud, allées sable, structures vertes), éclairage chaud du soleil (T100) avec une ambiance de ciel, **contours lisibles**. Aucune texture photo ; des dégradés ou du bruit procédural léger au plus.
2. **Sol** : prairie stylisée autour des bâtiments ; **terre travaillée** sous les planches (brun, légèrement plus sombre quand la planche est occupée) ; allées et chemins (T61) en sable ou en gravier clair ; pas de vide gris.
3. **Qualité « Belle »** : ombres portées du soleil (serres, bâtiments, plants), occlusion douce au pied des volumes, antialiasing. **« Champ »** : la même palette, sans ombre portée.
4. **Choix automatique** au premier lancement : « Belle » si l'appareil tient au moins 50 images par seconde sur les 60 premières, sinon « Champ » ; repli sur « Champ » sous 30 images par seconde pendant 3 s, avec un message discret. Le choix manuel dans les réglages de la 3D prime et reste mémorisé sur l'appareil.
5. **Lisibilité d'abord** : couleurs des familles (T27b), filtres, étiquettes et balises restent lisibles de jour comme de nuit (contraste vérifié par test sur les couleurs calculées).
6. **Validation visuelle** : à chaque version, une capture de la démo (vue d'ensemble, vue proche d'une serre, de jour et de nuit, en « Belle » et en « Champ ») est montrée à Théophane. **Le ticket n'est fusionné qu'avec son accord.**

## Critères d'acceptation

- [ ] Tests : palette et contrastes (familles sur la terre, de jour et de nuit), choix automatique de qualité.
- [ ] Test e2e : en CPU ralenti ×4, la qualité choisie est « Champ » et la fluidité mesurée ne régresse pas.
- [ ] Captures de la règle 6 jointes à la PR ; accord de Théophane.
- [ ] Tout relèvement de `jsVue3dGzKio` justifié dans la PR.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

La bâche, les arceaux et les plants détaillés (T102) ; les états des équipements (T103).
