# T111 — Arbres, haies, bassins et cours : dans le plan, l'import et la 3D — critique

## Objectif

Théophane ne voit pas ses arbres (2026-12-17). Son brouillon de plan (préparé dans une autre conversation d'après ses photos de drone) en relève **171** en 7 groupes (Noyers 50, Bois nord-est 40, Arbres sud-est 43, Haie à l'ouest de la route 22, Haie entre la route et le bassin 11, arbustes 5), **3 bassins d'infiltration** et **3 cours** (cour des hangars, parking du magasin, cour du poulailler). L'import (T95) les ignore : l'appli n'a rien pour les garder.

## Dépend de

T95 (import d'un plan), T61 (chemins et points du plan), T101 (style « jeu vidéo propre »).

## Périmètre

- `packages/db/migrations/` et `packages/db/` : tables `arbre` et `surface_plan` (bassin, cour), par ferme.
- `packages/core/src/placement/` : validation (pur, testé).
- `packages/sync/`, `powersync/`, `apps/api/src/sync/` : synchro, mêmes règles que les chemins (T61).
- `apps/web/src/ecrans/placement/` : import (clés `arbres`, `surfaces`), pose dans l'éditeur.
- `apps/web/src/ecrans/plan3d/` : rendu.
- `docs/plan-prepare.md`, `docs/modele-donnees.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Arbre** : position `{x, y}` dans le repère du plan, rayon de couronne (0,3 à 15 m), hauteur (0,5 à 40 m), sorte (`feuillu`, `conifere`, `fruitier`, `noyer`, `arbuste`), groupe facultatif (texte de 1 à 80 : « Haie à l'ouest de la route »). Au plus 2 000 arbres par ferme.
2. **Surface du plan** : `bassin` ou `cour`, nom, contour (mêmes règles que les zones : 3 à 200 points, sans croisement, à 5 km au plus de l'origine). Ce n'est pas une zone de culture : aucune planche, aucune série.
3. **Import** : le fichier de plan (`docs/plan-prepare.md`) accepte `arbres` et `surfaces`. Ils comptent dans la limite d'éléments, que l'on porte de 500 à 1 000 pour ces deux listes seulement. Aperçu, pose, « Enregistrer », annulation : comme le reste.
4. **Éditeur** : poser un arbre d'un tap (sorte, hauteur), le déplacer, le retirer ; dessiner une surface comme un contour de zone. Plan verrouillé (T87) respecté.
5. **3D** : arbres stylisés « jeu vidéo propre » (T101), instanciés (une géométrie par sorte), avec leur ombre en « Belle » ; bassins en eau, cours en gravier. Au téléphone, au plus 2 appels de dessin de plus.
6. **Isolement** : tout est filtré par ferme, côté serveur et règles de synchro.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord : validation, isolement entre fermes, synchro, import.
- [ ] Test : un plan de 171 arbres, 3 bassins et 3 cours s'importe, s'annule, se réimporte.
- [ ] Test e2e : la 3D de la démo montre des arbres, sans régression de fluidité.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Le suivi des arbres comme culture (récoltes des noyers : c'est la zone « Noyers »).
