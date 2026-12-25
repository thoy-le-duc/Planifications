# T177 — Deux tests de la 3D rouges au hasard, et le script de fusion

**Constat (25 décembre, nuit).** La CI rougit sur des changements sans rapport, et bloque les fusions.

1. `apps/web/src/ecrans/plan3d/voirie-raccords.test.ts:51` (200 chemins croisés) : 50,17 ms sur `main` après T172, puis 50,36 ms sur T163, pour une borne de 50. Déjà relancé une fois sur `main`.
2. `apps/web/e2e/vue-3d-finitions.e2e.ts:44` (T131, au téléphone, sur la démo) : « À prévoir » ouvert, la caméra n'a pas bougé (run 51859283792, T163).
3. `scripts/attendre-fusion.sh` cherche la CI par commit seulement : si deux branches partagent un commit, il lit celle de l'autre.

**Dépend de** : rien. Normal. **Périmètre** : `apps/web/src/ecrans/plan3d/`, ces deux tests, le script.

## Règles

1. Raccords : trouver ce qui coûte et l'accélérer, résultat identique au bit près. La borne de 50 ms reste.
2. Caméra : établir la cause avant de corriger. Si le maraîcher peut perdre le recadrage sur un téléphone lent, c'est l'appli qu'on corrige. Ne pas allonger une attente ni relancer pour masquer.
3. Script : ne regarder que la CI de la branche demandée.

## Critères d'acceptation

- [ ] Raccords : temps avant et après, mesurés en alternance ; même dessin.
- [ ] Caméra : la panne est reproduite, ou sa cause prouvée ; un test rouge la montre, puis passe.
- [ ] Aucune borne relevée, aucun test désactivé, morceau 3D sous son plafond.
