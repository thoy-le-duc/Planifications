# T178 — Récoltes de pérennes sans campagne : partout les mêmes — critique

**Dépend de** : T161. Restes de sa relecture : une récolte sans série ni campagne ne dit que ses planches.

1. Serveur (`apps/api/src/sync/serie.ts:485`) : la date de plantation d'une pérenne ne peut pas passer après une récolte sans campagne, comme sur le téléphone.
2. Serveur (`serie.ts:571`) et téléphone : supprimer une pérenne déjà récoltée sans campagne.
3. Historique : `cultureDe` lit les pérennes d'aujourd'hui, donc « Culture retirée » après l'arrachage, ou le mauvais nom après une replantation. Lire à la date de la récolte.
4. 3D (`apps/web/src/ecrans/plan3d/donnees-plants.ts`) : une pérenne récoltée sans campagne se montre récoltée (fraises : le rouge disparaît, règle de T146).
5. `apps/api/src/sync/resume.ts` : le nom de la culture dans une saisie refusée.
6. Piste : le mouvement de stock (`mouvement_stock` → `article_stock`) donne l'espèce et la variété exactes de chaque récolte notée au pavé, même quand les planches sont ambiguës.

## Critères d'acceptation

- [ ] Un test rouge par point (1 à 5).
- [ ] Le serveur et le téléphone refusent et acceptent les mêmes cas (points 1 et 2).
