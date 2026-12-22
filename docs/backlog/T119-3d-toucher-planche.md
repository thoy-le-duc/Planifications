# T119 — 3D : toucher une planche, voir ce qui y pousse, planter ici

## Objectif

Demande de Théophane du 2026-12-22 : « en pratique devant le champ, on dit hop, on plante des radis […] on visualise beaucoup mieux » qu'en tableau. La 3D devient l'endroit où l'on travaille. Aujourd'hui, toucher une planche répond par sa zone (`pointage.ts`) : on ne peut rien y faire.

## Dépend de

T117, T12 (formulaire de série), T05 (besoins).

## Périmètre

- `apps/web/src/ecrans/plan3d/` : pointage d'une planche, surbrillance, fiche.
- `apps/web/src/ecrans/plan/EcranPlan.tsx` : ouvrir le formulaire de série depuis la 3D.
- `apps/web/src/ecrans/serie/` : seulement pour partager l'affichage des besoins déjà calculés.
- `apps/web/e2e/`, `docs/suivi/`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Un tap franc sur une planche la choisit** : elle s'allume, et une fiche s'ouvre en bas de l'écran sans cacher la planche. Au téléphone, une planche fine se touche sans viser : la plus proche du doigt gagne. Glisser et pincer ne choisissent rien. De loin, quand les planches sont trop petites, le tap vole vers la zone comme aujourd'hui.
2. **La fiche dit**, à la semaine affichée : la planche et sa zone, la culture en place et son stade, sinon « Libre » et jusqu'à quand, puis la culture suivante.
3. **« Planter ici »** ouvre le formulaire de série existant, prérempli avec cette planche et la semaine affichée. Conflits et rotation restent signalés comme aujourd'hui. Gérant seulement, comme en 2D.
4. **Après l'enregistrement, on revient dans la 3D au même endroit**, la culture est sur la planche et « Annuler » reste proposé.
5. **Semences et plants** : la fiche d'une culture prévue montre les besoins calculés par le cœur (T05), en grammes ou en plants. Donnée manquante : l'appli dit laquelle, elle n'invente pas de chiffre.
6. Aucun nouveau calcul agronomique dans l'écran : tout vient du cœur.

## Critères d'acceptation

- [ ] Tests rouges d'abord : pointage d'une planche tournée, sous serre, entre deux planches ; glissé qui ne choisit rien.
- [ ] Test : la fiche d'une planche libre, occupée, puis occupée plus tard.
- [ ] Test e2e au téléphone (démo) : toucher une planche libre, planter des radis, revoir la 3D avec les radis, annuler.
- [ ] Test : besoins affichés identiques à ceux du formulaire ; donnée manquante nommée.
- [ ] Capture au téléphone dans `docs/suivi/`, `pnpm verif` passe en entier.

## Hors périmètre

La dictée (T105), choisir plusieurs planches à la fois.
