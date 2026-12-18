# T107b — L'agent : durcir le rôle `agent_lecture` (verrous, transactions, tables temporaires) — critique

## Objectif

T107 a donné au serveur MCP un rôle Postgres en SELECT seul. Les relectures ont laissé des limites connues, écrites dans `docs/modele-donnees.md`, à fermer **avant la mise en service de l'agent** (T105) si son adresse de connexion venait à fuir.

## Dépend de

T107.

## Périmètre

- `packages/db/migrations/` : nouvelle migration.
- `apps/api/` seulement pour rendre au rôle de l'API les droits retirés à PUBLIC.
- `docs/mise-en-ligne.md`, `docs/modele-donnees.md`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Verrous consultatifs** : une seule session de l'agent peut prendre `hashtextextended('ferme:'||id,0)` (verrou de `apps/api/src/sync/upload.ts`) et bloquer les envois de toutes les fermes. Retirer `pg_advisory_*` à PUBLIC et les rendre au rôle de l'API (et à celui de PowerSync s'il s'en sert : vérifier dans ses sources épinglées) ; si le retrait ne peut pas prendre sur Neon, le dire comme pour 0051.
2. **TEMP et numéros de transaction** : `REVOKE TEMP ON DATABASE … FROM PUBLIC` (rendu aux rôles qui en ont besoin) ; `txid_current` / `pg_current_xact_id` retirés à PUBLIC si rien ne s'en sert.
3. La requête de vérification de l'étape 9 de `docs/mise-en-ligne.md` ne doit pas échouer si `powersync_role` n'existe pas (PowerSync auto-hébergé sous un autre nom).
4. La boucle de 0051 ne doit pas arrêter la migration si un rôle de réplication est supprimé pendant qu'elle tourne.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord, pour chaque règle, avec un rôle d'API et un rôle PowerSync non superutilisateurs.
- [ ] `pnpm verif` et `pnpm e2e:synchro` passent.
