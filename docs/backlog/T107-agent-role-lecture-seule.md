# T107 — L'agent : un rôle Postgres en lecture seule, et ses suites (relecture T104) — critique

## Objectif

Avant toute mise en service de l'agent (T105), son accès à la base ne doit pas pouvoir écrire, même si sa configuration fuite. Aujourd'hui, la lecture seule n'est garantie que par le code (transaction READ ONLY).

## Dépend de

T104.

## Périmètre

- `packages/db/migrations/` : rôle Postgres en SELECT seul (`default_transaction_read_only`), sans mot de passe dans le dépôt.
- `apps/mcp/src/` : suites de la relecture.
- `docs/mise-en-ligne.md` (où créer le mot de passe du rôle), `docs/modele-donnees.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. Le serveur MCP se connecte avec ce rôle. Toute écriture est refusée par Postgres, test à l'appui.
2. `trouver_emplacement` : les planches d'une zone comptent dans le plafond de 200 lignes (pagination), et une coupe à 2 000 candidats est signalée, jamais silencieuse.
3. Les codes avec œ, æ, ß sont comparés comme dans le code JavaScript (même normalisation des deux côtés).

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord, pour chaque règle.
- [ ] `pnpm verif` passe en entier.
