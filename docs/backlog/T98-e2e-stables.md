# T98 — Tests e2e stables sous charge : vue-3d-deroule et import

## Objectif

Deux tests de bout en bout échouent par intermittence pendant une passe complète de `pnpm e2e` (CPU ralenti ×4), puis passent quand on les relance seuls. Ils risquent de faire rougir la CI sans raison. Constats de décembre 2026 :
- `vue-3d-deroule` : délai de 15 s dépassé pendant T95, T96 et T97 ;
- `import.e2e.ts` : tâche longue mesurée à 56 ms pour une limite de 50 ms, pendant T97.

## Dépend de

T19 et T11d (méthode des tests de temps robustes).

## Périmètre

- `apps/web/e2e/` : les deux tests et leurs outils de mesure.
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. Mesures robustes, comme pour T19 : médiane, répétitions, attente d'un état stable plutôt qu'un délai fixe.
2. Aucune limite relevée en silence. Toute limite qui bouge est justifiée dans la PR.

## Critères d'acceptation

- [ ] Trois passes complètes de `pnpm e2e` d'affilée sont vertes.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

Les autres tests e2e.
