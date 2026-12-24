# T142 — Plantations pérennes : « les 13 rangs à droite plantés en X, le reste en Y » — critique

**Demande de Théophane (24 décembre)** : « pour le champ asperge, les 13 rangs à droite ont été plantés en année X, les rangs restants en année Y ».

**Constat.** Tables `plantation`, `campagne` et `occupation.plantation_id` présentes, lues en 2D et en 3D, mais aucun écran ne les crée et le serveur les refuse (`table_interdite` ; `packages/core/src/saisies/serie.ts:327`).

**Dépend de** : T105, T119. **Critique** : base, synchro, isolement entre fermes.

## Règles

1. **Saisie** : espèce, variété (facultative), planches ou rangs, **année seule ou date complète**, nombre de plants facultatif. Une année seule reste une année : la précision est enregistrée, jamais un 1er janvier affiché comme une vraie date. Migration additive ; les plantations existantes ne changent pas.
2. **Choisir un groupe** : toute la zone, une liste, « les N à droite / à gauche », « le reste ». Calcul pur dans le cœur, d'après les positions du plan. Droite = l'est du plan, nord en haut ; pour des rangs est-ouest, la question est posée. Une planche non placée n'est jamais devinée : elle est signalée.
3. **« Le reste »** = les planches de la zone ni citées dans la phrase, ni déjà occupées par une plantation en place. Exemple : 20 rangs numérotés 1 à 20 d'ouest en est, « les 13 à droite en 2019, le reste en 2022 » → 8 à 20 en 2019, 1 à 7 en 2022.
4. **Confirmation** : le nom des planches retenues est écrit en clair, avec un bouton « Inverser droite et gauche ». Rien n'est écrit avant « Valider » ; annulable.
5. **Dictée et écran donnent la même écriture**, par le même code. Les emplacements de sorte `rang` sont acceptés dans les deux.
6. **Serveur** : `plantation` et ses occupations acceptées seulement dans la ferme du jeton, planches et espèce de cette ferme, conflits de place signalés comme pour une série. Arrachage : une date, sans rien effacer.
7. Une fois saisie, la plantation se voit sur le plan, dans la 3D et dans la fiche de planche (« Asperge, plantée en 2019 »).

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord : exemple de la règle 3 ; rangs est-ouest ; planche non placée ; moins de N planches ; autre ferme refusée ; année seule relue comme année après synchro et export.
- [ ] Test e2e : dicter la phrase, voir les deux groupes, valider, les voir dans Planches, annuler.
- [ ] Export JSON et CSV, import, règles de synchro à jour. `pnpm verif` et `pnpm e2e:synchro` passent.

## Hors périmètre

Récoltes par campagne, rendement selon l'âge.
