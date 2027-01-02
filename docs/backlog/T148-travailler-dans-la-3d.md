# T148 — Travailler dans la 3D : fait, récolte, traitement sur la planche

**Demande de Théophane (24 décembre)** : les salariés vont sur place, voient ce qu'il y a à faire dans la 3D, notent les récoltes et les traitements « facilement de cette manière-là ».

**Constat.** La 3D montre les travaux du jour, mais en lecture seule.

**Dépend de** : T119, T131. Normal : réutilise les saisies existantes d'Aujourd'hui.

## Règles

1. Toucher une planche montre ce qu'il y a à y faire aujourd'hui, avec « Fait » en un tap.
2. « Récolte » et « Traitement » s'ouvrent depuis la fiche, planche et culture déjà remplies. Mêmes formulaires, mêmes règles (délai avant récolte), même annulation, hors ligne compris.
3. Un salarié ouvre la 3D sur ses travaux ; la planche faite change d'aspect tout de suite.
4. Boutons d'au moins 44 px, utilisables avec des gants.

## Critères d'acceptation

- [x] e2e au téléphone, hors ligne, en compte `equipier` : fait, récolte, traitement, annuler. (`apps/web/e2e/vue-3d-travailler.e2e.ts` ; captures `docs/suivi/T148-a-faire.png` et `T148-fait.png`.)
