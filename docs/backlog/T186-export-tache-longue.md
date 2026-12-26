# T186 — L'export fige l'écran un instant de temps en temps

**Constat (26 décembre).** `apps/web/e2e/export-arriere-plan.e2e.ts:163` (grande ferme, hors ligne, processeur ralenti ×4) : une tâche de 73 ms sur T182 (run 51925143467), puis 90 ms sur T176 (run 51949987330), pour 50 permis. Ni T182 ni T176 ne touchent l'export. T168, fusionné le matin même, y a ajouté `recolte-par-serie.csv`.

**Dépend de** : T168. Normal. **Périmètre** : `packages/core/src/export/`, `packages/sync/src/` (export), l'écran Ferme.

## Règles

1. Trouver la tâche longue et la prouver : avant T168, après T168, `main`.
2. Aucune tâche de plus de 50 ms, avec une vraie marge. Borne inchangée.
3. Même archive à l'octet près.

## Critères d'acceptation

- [ ] Mesures en alternance, avant T168 et `main`, puis corrigé.
- [ ] 20 passages de suite verts, processeur ralenti ×4 et machine chargée.
