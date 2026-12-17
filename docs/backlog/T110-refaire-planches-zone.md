# T110 — Refaire les planches d'une zone ou d'une serre (à préciser, Q62)

## Objectif

Le plan importé met 4 planches de 1,20 m par chapelle dans la serre à légumes ; Théophane parle de **6 par chapelle** (2026-12-17) : à confirmer (Q62). Il faut pouvoir corriger ça en un geste, sur une zone ou sur toute une serre, sans perdre l'historique de culture.

## Dépend de

T89 (fiche « Serre ou tunnel », calcul des planches), T97 (retirer en gardant l'historique), T108.

## Périmètre

- `apps/web/src/ecrans/placement/` et `apps/web/src/ecrans/parcellaire/` : action « Refaire les planches ».
- `packages/core/src/placement/` : calcul (réutiliser celui de T89, pas le copier).
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. Sur une zone, ou sur toutes les cases d'une serre en grille : « Refaire les planches » avec nombre, largeur, passe-pied et longueur (mêmes champs et même calcul que la fiche de T89), aperçu avant d'enregistrer.
2. Les anciennes planches sont **retirées** (date de fin, comme T97), jamais supprimées ; les nouvelles portent le lien « remplace » vers celles qu'elles recouvrent, pour garder la rotation (modèle de données, emplacement).
3. Une planche qui porte une série en cours ou à venir : l'aperçu la signale et demande où la reporter, ou de garder l'ancienne planche jusqu'à la fin de la série. Rien n'est perdu sans confirmation.
4. Une case peut garder un nombre différent (E5 : 2 planches) : on refait la serre, puis on modifie E5 seule.
5. Un seul enregistrement, annulable.

## Critères d'acceptation

- [ ] Test : 18 zones de 4 planches → 18 zones de 6 planches, anciennes retirées avec lien « remplace », historique de rotation conservé.
- [ ] Test : une série en cours sur une ancienne planche est signalée, jamais perdue.
- [ ] Test e2e : refaire la serre, annuler, tout revient.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Le dessin 3D (T108).
