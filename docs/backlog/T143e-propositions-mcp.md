# T143e — Un assistant prépare, l'appli valide (MCP) — critique

**Dépend de** : T143d, T107b. Tests rouges déjà écrits : même branche que T143d (`apps/mcp/src/saisies.integration.test.ts`, `sync/proposition.integration.test.ts`, `dicter/propositions.test.tsx`).

1. Un outil d'écriture MCP ne crée qu'une ligne `proposition`, dans la ferme du jeton. Le rôle MCP est aujourd'hui en lecture seule : un rôle à part, qui ne peut écrire que cette table, par migration.
2. La proposition se valide dans l'appli, avec le même écran que la dictée ; une seule décision ; expirée après 7 jours.
3. Gérant et équipier gardent leurs droits ; un membre retiré ne peut plus rien proposer.
