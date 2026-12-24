# T127 — Une grande serre est un seul bâtiment : forme en L, allées intérieures — critique

## Objectif

Retour de Théophane du 2026-12-23, photos de drone à l'appui : « la serre est une seule serre et les chemins sont à l'intérieur ». Dans sa ferme, la grande serre est faite de 10 bâtiments collés, avec un vide au milieu. « Regrouper en un module » (T112b) ne sait réunir que des tronçons de même longueur et un rectangle plein.

## Dépend de

T112b, T112c, T88.

## La serre à représenter (exemple chiffré)

13 chapelles de 9,60 m (124,80 m de large), 300,80 m de long : un tronçon de 118,10 m, une allée intérieure de 4,80 m, un tronçon de 177,90 m.
- Tronçon 1 : les 13 chapelles (Pivoines 1-2, chapelle en attente 3, Asperges 1 4-7, Asperges 2 8-10, Asperges 3 11-13).
- Tronçon 2 : chapelles 1 à 9 entières (Kiwis jaunes 1, 2, 3) ; chapelle 10 (Kiwis jaunes 3 nord) longue de 130,80 m seulement, alignée sur le bout du bâtiment ; chapelles 11 à 13 absentes. C'est la découpe côté poulailler.

## Périmètre

- `packages/db/` (migration additive), `packages/sync/`, `powersync/`, `apps/api/src/sync/` : la description de la grille.
- `packages/core/src/placement/` : `cases.ts`, `module.ts`, `bandes.ts`, et l'emprise réelle partout où le rectangle sert d'emprise.
- `apps/web/src/ecrans/placement/` (regrouper, dessiner), `apps/web/src/ecrans/plan3d/` (murs, toit, sol, pointage, allée).
- `docs/modele-donnees.md`, `docs/plan-prepare.md`.

## Règles

1. **Tronçons de longueurs différentes**, chacun avec sa longueur, et une largeur d'allée par intervalle.
2. **Cases absentes ou raccourcies** : l'emprise de la serre est leur réunion. Rien n'est « dans la serre » dans la découpe : ni planche, ni toit, ni sol, ni toucher.
3. **L'allée est intérieure** : sous le toit, avec un sol, sans mur extérieur de part et d'autre. La vue à hauteur d'homme (T122c) la traverse.
4. **Regrouper** accepte ces serres : zones, planches et historique gardent leur identifiant et leur place au centimètre. Un seul enregistrement, annulable.
5. **Un téléphone d'avant la mise à jour** ne perd rien et n'affiche rien d'absurde : une grille simple reste écrite comme aujourd'hui.
6. Serres existantes inchangées, au pixel près.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord, sur la serre ci-dessus (données fictives aux mêmes mesures) et sur trois tronçons égaux.
- [ ] Planche posée ou touchée dans la découpe : hors serre.
- [ ] Regrouper puis annuler rend exactement les lignes d'avant ; second téléphone à jour après synchro.
- [ ] Captures : plan et 3D, avant et après.
- [ ] `pnpm verif` et `pnpm e2e:synchro` passent.

## Ensuite

Appliquer à la vraie ferme par l'atelier, avec l'accord de Théophane sur l'avant et l'après.
