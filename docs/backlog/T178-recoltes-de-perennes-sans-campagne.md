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
- Après le geste, chaque récolte en vigueur doit encore avoir une culture, planche par planche : supprimer une plantation ou changer sa date n'est refusé que si une récolte n'en aurait plus. Une autre pérenne en place ce jour-là la garde, et l'écran le dit (« restera notée pour Fraise »). Remplace « dans le doute, refusée », abandonnée à la relecture : une plantation saisie par erreur ne pouvait plus se retirer.
- Même règle au téléphone pour une date d'arrachage. **Pas sur le serveur** : un ancien téléphone envoie de bonne foi un arrachage daté avant une récolte, son lot serait refusé. Ticket de suite à écrire.
- Un refus donne une issue qui marche même pour une vieille récolte (l'historique d'Aujourd'hui s'arrête à 7 jours) : arracher, choisir une autre date, ou noter d'abord l'autre culture.
- 3D sans campagne : la récolte ouvre la saison, 14 jours sans récolte la ferment (`JOURS_SAISON_OUVERTE`).
- « Annuler » (plantation saisie ou dictée, date corrigée) : une récolte arrivée entre-temps est dite, rien n'est écrit.
