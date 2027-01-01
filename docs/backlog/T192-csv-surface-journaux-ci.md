# T192 — Registre : surface inconnue vide dans le CSV ; les journaux de la CI se lisent de nouveau

**Réponses de Théophane du 1er janvier 2027** : oui à Q71 et à Q72. Deux petites demandes dans un seul ticket, pour un seul passage de CI.

**Dépend de** : T188. Normal. **Périmètre** : `packages/core/src/phyto/`, `packages/core/src/export/` (le registre CSV seulement), `scripts/`, `.claude/agents/lecteur-ci.md`, les docs qui le citent.

## Règles

1. **CSV du registre des traitements** : une surface inconnue (0 enregistré) donne une **case vide**. Une vraie surface ne change pas. Même règle que l'écran, « surface inconnue » (T188).
2. L'export complet des tables (JSON et CSV, pour tout reprendre) garde la valeur enregistrée : rien de perdu, rien de réécrit en base.
3. **`lecteur-ci`** lit les journaux avec `scripts/journal-ci.sh`, qui ne fait que des lectures (`gh api`, méthode GET), sur ce seul dépôt, et borne sa sortie. Aucune relance, aucune écriture.
4. Le chef d'équipe ne lit toujours pas les journaux lui-même.

## Critères d'acceptation

- [x] Tests rouges d'abord : surface 0, surface réelle, surface à virgule ; le reste de la ligne inchangé ; export complet inchangé.
- [x] Le script refuse tout argument qui n'est pas un numéro, et sa sortie ne dépasse pas la borne.
- [x] Essayé sur un vrai passage rouge : 53023635865.
