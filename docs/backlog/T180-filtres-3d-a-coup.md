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

## Recherche du 26 décembre (nuit) : cause non établie

Non reproduit : 160 bascules sous charge (86 ms au pire), 80 processeur ralenti ×4 (145 ms au pire, médiane 65), deux cœurs ou un seul (57 et 44 ms). Sur ces bascules, ni compilation WebGL, ni reconstruction de géométrie, ni travail d'ouverture visible après « prête ». La première bascule est souvent la plus lente. Vu sans lien prouvé : le Chromium sans carte graphique relit chaque image de la toile (25 à 50 ms d'attente sur le fil principal tant que les véhicules roulent), et une image de 240 à 300 ms sans script pendant l'ouverture. Le message d'échec porte désormais le détail de chaque répétition : partir de la prochaine annotation rouge.
