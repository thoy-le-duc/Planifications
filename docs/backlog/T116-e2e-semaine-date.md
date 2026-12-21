# T116 — Tests e2e « changer de semaine » : ne plus dépendre de la date du jour (bug)

## Objectif

Depuis le 21 décembre 2026, deux tests e2e échouent sur toutes les PR (vu sur la PR #316, T103) : `e2e/vue-3d.e2e.ts:243` et `e2e/vue-3d-jumeau.e2e.ts:219`, étape « changer de semaine ». Le curseur de semaine de la 3D démarre sur la semaine du jour (S52, avant-dernière des 53 semaines de la saison 2026) : la séquence en dur droite, droite… atteint S53 au premier appui, et le second `ArrowRight` ne change rien : la marque « image dessinée » n'arrive jamais, délai dépassé. Le 20 décembre, la CI de `main` était verte.

## Dépend de

—

## Périmètre

- `apps/web/e2e/` (ces deux tests et leurs aides).
- Si la cause est dans l'appli (le curseur ne devrait pas être bloqué en fin d'année), `apps/web/src/ecrans/plan3d/` : la correction y va, avec un test unitaire.
- `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. Les tests ne dépendent plus de la date à laquelle ils tournent : semaine de départ fixée, ou flèche choisie selon la position du curseur (gauche si on est sur la dernière semaine).
2. Aucun seuil de temps n'est relevé, aucun test n'est désactivé.
3. Si l'appli elle-même se comporte mal en fin d'année (curseur bloqué, saison qui ne passe pas à l'année suivante), le dire au journal et le corriger si c'est dans le périmètre.

## Critères d'acceptation

- [ ] Les deux tests passent à la date du jour et en simulant le 31 décembre et le 1er janvier (horloge Playwright ou date injectée).
- [ ] `pnpm verif` passe en entier.
