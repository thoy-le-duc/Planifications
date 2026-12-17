# T108 — 3D : les chapelles d'une serre sont celles du plan, et la serre-module se reconnaît

## Objectif

Théophane compte 10 arceaux sur la largeur de sa serre à légumes, alors qu'elle a 6 chapelles (remarque du 2026-12-17). Cause trouvée : `nombreDeNefs` (`apps/web/src/ecrans/plan3d/scene.ts`, vers la ligne 195) invente le nombre de chapelles d'après la largeur (une tous les 4 à 10 m) au lieu de lire la grille de la serre (T88). C'est contraire à T91 : la 3D montre exactement le plan.

## La serre à légumes de Théophane (réponse du 2026-12-17)

- 6 chapelles de 9,60 m (57,6 m de large) ; **une chapelle = 6 planches** de large.
- Sur la longueur, 3 tronçons (M, E, F) séparés par des allées de 4,40 m ; **une case = une zone** : M1, E1, F1, M2, E2, F2… (lettre du tronçon, numéro de la chapelle).
- Une allée entre deux tronçons fait **une travée** : l'écart entre deux poteaux sur la longueur.
- E5 sert d'allée de circulation : en général 2 planches seulement y sont cultivées.

## Dépend de

T88 (grille de serre), T91.

## Périmètre

- `apps/web/src/ecrans/plan3d/` : formes des serres.
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. Une serre qui a une grille est dessinée avec **exactement `nb_chapelles` chapelles**, de largeur égale (largeur de la serre ÷ nb_chapelles), alignées sur les cases de la grille. Un arceau, un faîtage et une gouttière par chapelle ; des poteaux sur chaque ligne entre deux chapelles ; les allées entre tronçons restent visibles.
2. Une serre sans grille garde une seule nef (aucune chapelle inventée). Le nombre n'est plus jamais déduit de la largeur.
3. **Poteaux sur la longueur** : une rangée de poteaux à chaque travée, la travée étant la largeur d'allée de la grille (4,40 m chez Théophane) ; les allées tombent donc entre deux rangées de poteaux.
4. **Serre-module** (une serre en grille de plusieurs chapelles, comme la serre à légumes de Théophane avec ses zones M, E et F) : une seule structure continue, poteaux et gouttières **verts** (couleur de structure des serres de Théophane), les zones dedans restent visibles et nommées.
5. Les planches restent celles du plan, à leur place : ce ticket ne déplace ni ne crée aucune planche.

## Critères d'acceptation

- [ ] Test : une serre 57,6 m de large en grille 6 × 3 → 6 chapelles de 9,60 m dans la 3D, 5 lignes de poteaux intérieures.
- [ ] Test : grille 6 × 3 avec allée de 4,40 m → poteaux tous les 4,40 m sur la longueur, aucun poteau au milieu d'une allée.
- [ ] Test : une serre sans grille → une seule nef, quelle que soit sa largeur.
- [ ] Les tests de fluidité de la 3D ne régressent pas.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Le rendu « Belle » (T101, T102) ; le nombre de planches par chapelle (Q62).
