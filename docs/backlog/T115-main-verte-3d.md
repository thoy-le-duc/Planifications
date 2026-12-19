# T115 — Main verte : tests de fluidité de la 3D stables en CI (correction de bug)

## Objectif

La CI de `main` est rouge depuis la fusion de T114 (run 50401559726) : trois tests de fluidité de la 3D (part 4/4) et un job « Tests unitaires et d'intégration » (job 155505085654). Les mêmes tests de fluidité échouent sur la PR #309 (T112b) avec un nombre d'images saccadées qui varie fortement d'un run à l'autre (5 à 78 intervalles fautifs), alors qu'ils passent en local (0 fautif). Tant que `main` est rouge, la boucle ne peut prendre aucun nouveau ticket.

## Dépend de

T113, T114.

## Périmètre

- `apps/web/e2e/vue-3d-camera.e2e.ts`, `apps/web/e2e/vue-3d-jumeau.e2e.ts`, `apps/web/e2e/vue-3d.e2e.ts` et leurs utilitaires de mesure.
- `apps/web/src/ecrans/plan3d/` si la cause est dans le rendu (T113/T114).
- Le test unitaire ou d'intégration rouge de `main`, et le code qu'il vise.
- `.github/workflows/` seulement pour la répartition des jobs, sans toucher aux secrets.

## Règles

1. Trouver la cause, ne pas masquer : pas de test désactivé, pas de seuil relevé sans mesure qui le justifie (comme T19 et T11d : mesure robuste à la charge, pas limite plus large).
2. Si T113 ou T114 a introduit un travail par image au bureau (ce que T114 dit avoir évité), le retirer.

## Critères d'acceptation

- [ ] Le job « Tests unitaires et d'intégration » de `main` : cause trouvée et corrigée.
- [ ] Les trois tests de fluidité passent sur la CI de la PR, et sur une relance complète de la part 4/4.
- [ ] Toute limite modifiée est justifiée par des mesures dans la PR.
- [ ] `pnpm verif` passe en entier.
