# T96 — Importer un plan calé sur un bâtiment déjà placé — **critique** (import de fichiers)

## Objectif

Théophane a déjà posé une partie de sa ferme à la main sur la photo IGN : la serre à légumes, le tri-tunnel avec Manon 1, 2, 3, les tunnels Dream et Gariguette, un hangar. Ces zones portent déjà des séries. Avec T95, son plan préparé est refusé, puisque les noms existent déjà. Et même accepté, il faudrait l'aligner à la main sur une ferme tournée d'environ 27°, sans pouvoir déplacer l'ensemble d'un geste.

Ce ticket permet de **caler l'import sur un bâtiment déjà placé, présent dans les deux**. Le plan prend la position et l'orientation de ce bâtiment. Ce qui existe déjà n'est pas recréé, et tout le reste tombe à sa place.

## Dépend de

T95 (fait).

## Périmètre

- `packages/core/src/placement/plan-prepare.ts` : fonctions pures nouvelles, sans changer le format du fichier (version 1).
- `apps/web/src/ecrans/placement/import-plan.tsx` : la fiche d'import, chargée à la demande. L'éditeur reste sous le plafond de T13r.
- Tests correspondants, `docs/plan-prepare.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles métier

1. **Éléments déjà présents.** Un élément du plan est « déjà présent » si la ferme contient un élément de même genre et de même nom, comparé comme `zonesEnConflit` (NFKC, espaces, casse) :
   - pour un bâtiment, un bâtiment ;
   - pour une zone, une zone.

   S'il y a au moins un élément déjà présent, l'aperçu ne refuse plus le fichier. Il affiche, à la place du refus de T95, « N éléments déjà dans la ferme : ils ne seront pas recréés », avec la liste des noms (`deja-presents-import-plan`). Ces éléments ne sont pas importés, et ne sont ni modifiés ni déplacés. Il en va de même pour tout leur contenu dans le plan : sous-zones d'une zone déjà présente, zone abritée et sous-zones d'un bâtiment déjà présent, planches de ces zones.
2. **Choix du calage.** L'aperçu liste les bâtiments du plan déjà présents et **placés** dans la ferme (`calage-import-plan`) : « Caler sur : Serre à légumes ». Le premier est choisi par défaut. Le choix « Centre de la vue », le comportement de T95, reste possible et devient la valeur par défaut quand aucun bâtiment n'est commun.
3. **Pose calée.** Avec un bâtiment de calage B, présent dans le plan (centre `c_p`, cap `o_p`) et dans la ferme (centre `c_f`, cap `o_f`) :
   - la rotation est `r = o_f − o_p` (modulo 360) ;
   - le plan tourne de `r` autour de `c_p`, puis se translate pour que `c_p` aille en `c_f`.

   Un bâtiment est symétrique par demi-tour : le bouton « Retourner de 180° » (`retourner-import-plan`) ajoute 180° à `r`, autour du même point. Le champ « Orientation du plan (°) » de T95 est caché en pose calée.

   Exemple chiffré :
   - B dans le plan : centre (10 ; 0), cap 90 ;
   - B dans la ferme : centre (100 ; 50), cap 117 ;
   - un bâtiment C du plan, au centre (10 ; 20) et au cap 90, est à 20 m au **sud** de B (le fichier a y vers le sud). Il se pose donc au centre (100 − 20·sin 27° ; 50 − 20·cos 27°) = (90,92 ; 32,18) dans le repère de la ferme (y vers le nord, convention de `poserPlan`), au cap 117 (signe corrigé après l'écriture des tests).

   Les tests fixent les valeurs exactes, en cohérence avec `poserPlan`.
4. **Écart de taille.** Si le bâtiment de calage n'a pas les mêmes dimensions dans le plan et dans la ferme (écart de plus de 10 % sur la longueur ou la largeur), un avertissement non bloquant affiche les deux tailles.
5. **Le reste ne change pas.** Mêmes limites que T95 : 500 écritures, 5 000 m, refus de l'appli. Le même lot unique est écrit par « Enregistrer », annulable. Le compte de l'aperçu ne compte que ce qui sera créé.

## Critères d'acceptation

- [ ] Cœur : `elementsDejaPresents(plan, ferme)` et `poserPlanCale(plan, calage, retourne)` sont purs et testés. L'exemple chiffré de la règle 3, le retournement de 180°, l'exclusion du contenu d'un élément déjà présent et l'écart de taille sont couverts.
- [ ] Écran :
  - un plan dont 3 zones existent déjà n'est plus refusé ;
  - liste des déjà-présents, calage proposé, pose calée au bon endroit ;
  - « Retourner de 180° » ;
  - « Enregistrer » n'écrit que le reste ;
  - les zones existantes, et leurs séries, sont intactes après « Enregistrer » puis « Annuler ».
- [ ] Aucun texte du fichier n'est interprété : mêmes protections que T95.
- [ ] `pnpm verif` passe en entier. Le poids de l'éditeur reste sous le plafond de T13r.

## Hors périmètre

- Déplacer à la main l'ensemble importé après la pose.
- Fusionner un élément du plan avec un élément existant de nom différent.
