# T112 — Une serre-module : un seul bâtiment pour plusieurs cultures

## Objectif

Pour Théophane, la « Grande serre photovoltaïque » est **un seul module** : pivoines (chapelles 1 et 2), chapelle en attente (3), asperges 1 à 3 (chapelles 4 à 13) et kiwis jaunes, tout sous la même structure. De même, la serre à légumes est un module de 6 chapelles avec trois tronçons (F, M, E) séparés par des allées de 4,70 m. L'import (T95) les a découpés en un bâtiment par culture (9 pour la grande serre, 3 pour la serre à légumes) : la 3D montre des serres séparées au lieu d'un module.

## Dépend de

T88 (grille), T108 (dessin d'une grille), T96 (calage sur un bâtiment).

## Périmètre

- `packages/core/src/placement/` : regroupement (pur, testé).
- `apps/web/src/ecrans/placement/` : action « Regrouper en un module ».
- `apps/web/src/ecrans/plan3d/` si besoin.
- `docs/plan-prepare.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Regrouper** : dans l'éditeur, on choisit des serres accolées ou alignées (même orientation, même largeur de chapelle) → un seul bâtiment qui les englobe, avec sa grille (chapelles, tronçons, largeur d'allée déduite des écarts réels). Les zones gardent leurs noms, leurs planches et leur historique ; elles deviennent des zones du module (cases ou groupes de chapelles).
2. **Plusieurs cultures dans un module** : une zone du module peut couvrir plusieurs chapelles (« Asperges 1 » = chapelles 4 à 7).
3. Aperçu avant d'enregistrer, un seul enregistrement, annulable. Refus clair si les serres ne s'alignent pas (écart de chapelle, orientation).
4. **Import** : un bâtiment du fichier de plan peut déclarer ses zones par chapelles (`chapelles: "4-7"`), pour que le plan se réimporte directement en module.
5. La 3D dessine le module d'un seul tenant (T108), allées comprises.

## Critères d'acceptation

- [ ] Test : les 3 serres à légumes F, M, E (41,5 × 57,6 m, écart 4,70 m) → un module de 6 chapelles × 3 tronçons, allée de 4,70 m, 18 zones gardées avec leurs planches.
- [ ] Test : pivoines (2 chapelles) + attente (1) + asperges (4 + 3 + 3) → un module de 13 chapelles, zones sur plusieurs chapelles.
- [ ] Test : annuler remet les bâtiments d'avant.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Le rendu « Belle » (T101, T102).
