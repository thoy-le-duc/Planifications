# T197 — Les tests unitaires tiennent dans leur temps en CI

**Constat (1er janvier 2027).** Le job « Tests unitaires et d'intégration » prend de 11 à 20 minutes selon la machine, pour une limite de 20. Annulé sur `main` (run 53180062935) après la fusion de T196, sans aucun test en échec. Les bancs de la dictée pèsent lourd, et T183c en a ajouté un.

**Dépend de** : rien. Normal. **Périmètre** : `.github/workflows/ci.yml`, la configuration Vitest, les bancs de `apps/web/src/ecrans/dicter/`. Rien ne change dans l'appli.

## Règles

1. Les mêmes tests, tous, à chaque passage : répartis en parallèle sur plusieurs machines. Le nombre de tests passés avant et après est comparé et écrit dans la PR.
2. Aucune limite relevée, aucun test retiré, sauté ni allégé.
3. « CI verte » attend toutes les parts : une part rouge, annulée ou sautée la rend rouge.
4. `pnpm test` en local lance toujours tout.

## Critères d'acceptation

- [x] Chaque part sous 12 minutes sur trois passages de CI (au plus 6 min 51 s : runs 53185457635, 53186639896, 53187618949).
- [x] Une part en échec ou annulée rend « CI verte » rouge, prouvé (échec réel : run 53185457635 ; annulée ou sautée : `ci-parallele.test.ts`).
