# T122 — 3D : être dans la ferme, plus fluide et plus belle

## Objectif

Théophane, 2026-12-22 : « qu'on soit à l'intérieur de celle-ci, beaucoup plus fluide, beaucoup plus belle, et qu'on visualise beaucoup mieux ».

## Dépend de

T119.

## Périmètre

- `apps/web/src/ecrans/plan3d/`, `apps/web/e2e/`, `docs/suivi/`, `docs/backlog/README.md`, `docs/journal.md`.

## Règles

1. **Descendre dans la ferme** : depuis la fiche d'une planche ou d'une zone, « Voir de près » amène la caméra à hauteur d'homme, dans l'allée, y compris sous la serre. On avance et on tourne la tête au doigt ; un bouton remonte à la vue d'ensemble.
2. **Reconnaître la culture sans lire** : de près, les dix cultures les plus présentes dans la ferme se distinguent par leur port, leur feuillage et leur fruit (carotte, radis, tomate, salade…), au bon stade pour la semaine affichée.
3. **Fluide** : pendant un geste, au téléphone de référence, la pire image reste sous 50 ms (33 ms mesurés sur la grande ferme sans arbre, 41 ms avec 171 arbres). La qualité baisse d'elle-même plutôt que de saccader.
4. Pas de nouvel élément de décor : l'effort va aux cultures, à la lumière et aux gestes.
5. **Accord de Théophane sur captures** avant la fusion (comme T101 et T102).

## Critères d'acceptation

- [ ] Tests rouges d'abord : la caméra ne traverse ni sol ni paroi, retour à la vue d'ensemble.
- [ ] Mesure de fluidité avant et après, dans la PR.
- [ ] Captures avant/après : vue d'ensemble, allée de plein champ, intérieur d'une serre.
- [ ] `pnpm verif` passe en entier.
