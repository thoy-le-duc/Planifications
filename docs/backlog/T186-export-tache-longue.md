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

## Constats (26 décembre) — cause non établie, rien n'est corrigé

- **T168 n'ajoute pas de calcul au fil principal.** `recolte-par-serie.csv` se calcule dans le worker de l'export. Traces Chrome, 10 exports de référence chacun, avant la fusion (2c7c1dd8) et `main` : temps CPU total du fil principal 3,24 s et 2,98 s ; tâche la plus longue en CPU, médiane 32 ms et 26 ms.
- **Des tâches longues existent déjà avant T168** (jusqu'à 78 ms dans les traces) : rendu de l'écran Ferme autour du tap (React), lancement de l'export (`EcranFerme`), réception des lignes de la base (`MessagePort.onmessage`), ramasse-miettes du fil principal (jusqu'à 92 ms).
- **Test tel quel, machine partagée** (quatre cœurs, charge 2 à 12) : rouge 1 fois sur 20 avant T168, 9 fois sur 30 sur `main`. L'écart n'est pas expliqué par la mesure CPU : il n'est ni établi ni écarté que la machine en soit la seule cause.
- Plusieurs tâches mesurées finissent **avant le tap** : la sonde est posée avant lui, alors que le test annonce « du tap au téléchargement ». Laissé tel quel.
- Quand le test rougit, son message dit maintenant chaque tâche : moment depuis le tap, avancement, scripts et rendu (« Long Animation Frames »). Le prochain rouge en CI dira laquelle viser.
