# T180 — Filtres de la 3D : une image trop longue de temps en temps

**Constat (26 décembre, nuit).** `apps/web/e2e/vue-3d-filtres.e2e.ts:252` (grande ferme, ordinateur) : une image sur cinq trop longue, sur des changements qui ne touchent pas la 3D. 267,5 ms sur T174 (run 51885758086), puis 231,2 ms sur T162 (run 51895096207), pour 150 permis au pire. Déjà 158 ms le 24 décembre. Une dizaine d'autres passages verts la même nuit, y compris sur des machines aussi lentes.

**Dépend de** : rien. Normal. **Périmètre** : `apps/web/src/ecrans/plan3d/`, ce test.

## Règles

1. Établir d'abord la cause : ce qui tombe dans la même image que la bascule (compilation de matériau, relecture des données, instantané écrit, ramasse-miettes, travail différé de l'ouverture).
2. Si le maraîcher peut le sentir en cochant une famille, l'appli se corrige.
3. Si c'est un travail d'ouverture encore en cours, le test attend un signal réel de l'appli (scène au repos), jamais un délai fixe, et l'appli ne se dit prête qu'une fois au repos.
4. Bornes inchangées : 100 ms de médiane, 150 ms au pire.

## Critères d'acceptation

- [ ] Cause prouvée, chiffres à l'appui ; mesures avant et après, en alternance.
- [ ] 20 passages de suite verts, processeur chargé.
- [ ] Aucun test désactivé ni affaibli, morceau 3D sous son plafond.
