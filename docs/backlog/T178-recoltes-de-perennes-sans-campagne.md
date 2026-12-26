# T178 — Récoltes de pérennes sans campagne : partout les mêmes — critique

**Dépend de** : T161. Restes de sa relecture : une récolte sans série ni campagne ne dit que ses planches.

1. Serveur (`apps/api/src/sync/serie.ts:485`) : la date de plantation d'une pérenne ne peut pas passer après une récolte sans campagne, comme sur le téléphone.
2. Serveur (`serie.ts:571`) et téléphone : supprimer une pérenne déjà récoltée sans campagne.
3. Historique : `cultureDe` lit les pérennes d'aujourd'hui, donc « Culture retirée » après l'arrachage, ou le mauvais nom après une replantation. Lire à la date de la récolte.
4. 3D (`apps/web/src/ecrans/plan3d/donnees-plants.ts`) : une pérenne récoltée sans campagne se montre récoltée (fraises : le rouge disparaît, règle de T146).
5. `apps/api/src/sync/resume.ts` : le nom de la culture dans une saisie refusée.
6. Piste, pas faite dans ce ticket : le mouvement de stock (`mouvement_stock` → `article_stock`) donne l'espèce et la variété exactes de chaque récolte notée au pavé, même quand les planches sont ambiguës.

## Critères d'acceptation

- [x] Un test rouge par point (1 à 5).
- [x] Le serveur et le téléphone refusent et acceptent les mêmes cas (points 1 et 2).

## Décisions (2026-12-26)

- Une seule règle, `packages/core/src/outils/perenne-de-recolte.ts`, lue par le téléphone et par le serveur. Tables de cas communes : `packages/core/src/plantation/test/`.
- Supprimer une plantation dont la planche portait deux espèces le jour d'une récolte : refusé dans le doute, avec la raison ; on propose d'arracher.
- Plantation connue par l'année seule : une récolte de cette année-là n'empêche qu'une date d'une année suivante, et rien quand une autre pérenne arrachée cette année-là l'explique.
- 3D sans campagne : la récolte ouvre la saison, 14 jours sans récolte la ferment (`JOURS_SAISON_OUVERTE`).
- « Annuler » (plantation saisie ou dictée, date corrigée) : une récolte arrivée entre-temps est dite, rien n'est écrit.
