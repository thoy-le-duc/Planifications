# T112b — Serre-module : enregistrer le regroupement et l'écran « Regrouper en un module » — critique

## Objectif

T112 a livré le regroupement dans le cœur (`regrouperEnModule`, `defaireModule`, pur et testé) et la clé `chapelles` du fichier de plan. Il manque de quoi **l'enregistrer** et **le faire à l'écran** : aujourd'hui, la synchro refuse de changer la zone parente d'une zone existante, et aucune colonne ne garde les chapelles d'une zone. L'éditeur et la 3D rangent les sous-zones case par case dans l'ordre des noms : sur la serre à légumes, les zones E tomberaient au tronçon de F, et « Asperges 1 = chapelles 4 à 7 » est impossible à enregistrer.

## Dépend de

T112.

## Décision (chef d'équipe, 2026-12-18, à contredire par Théophane)

Des **colonnes explicites** sur la zone plutôt qu'un rangement déduit des contours : `chapelle_debut`, `chapelle_fin`, `troncon` (entiers, nuls hors module). C'est ce que dit le fichier de plan (`chapelles: "4-7"`), c'est déterministe et testable ; déduire la case d'un contour dessiné serait fragile.

## Périmètre

- `packages/db/` : migration des trois colonnes (nulles par défaut, aucune donnée existante touchée).
- `powersync/` et `packages/sync/` : les colonnes dans les règles et le schéma local ; `placer` accepte le changement de `zone_parente_id` d'une zone existante **dans la même ferme seulement**.
- `apps/api/src/sync/` : contrôle serveur (zone parente de la même ferme, chapelles dans la grille du parent).
- `packages/core/src/placement/` : `casesDeSerre` lit les colonnes quand elles sont posées.
- `apps/web/src/ecrans/placement/` : action « Regrouper en un module » (choix des serres, aperçu, un seul enregistrement, annulable, refus clair).
- `apps/web/src/ecrans/plan3d/` : zones du module sur plusieurs chapelles.
- Import : la pose d'un plan utilise `chapelles` (T95, T96).

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord (base, synchro, isolement : une zone ne peut pas passer sous un bâtiment d'une autre ferme).
- [ ] Serre à légumes regroupée à l'écran : F, M, E restent sur leur tronçon, 18 zones avec leurs planches et leur historique.
- [ ] Grande serre : « Asperges 1 » couvre les chapelles 4 à 7 dans l'éditeur et la 3D.
- [ ] Annuler remet les bâtiments d'avant, y compris sur un second téléphone après synchro.
- [ ] Un plan avec `chapelles` se réimporte directement en module.
- [ ] `pnpm verif` et `pnpm e2e:synchro` passent.

## Reprises de la relecture de T112

- Avant de retirer la zone qui abritait une serre, vérifier qu'elle ne porte ni planche ni historique (le cœur ne voit pas les planches) : refuser ou déplacer, jamais de planche sans zone.
- À l'import, `chapelles` et `troncon` sont lus puis ignorés tant que T112b n'est pas fait : les appliquer, et d'ici là un avertissement dans l'aperçu.
- Aligner `chapelles` (null si absent) et `troncon` (omis si absent) dans le plan lu, en mettant à jour l'exemple attendu de T95 dans un commit justifié.
