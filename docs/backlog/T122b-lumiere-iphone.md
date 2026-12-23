# T122b — 3D : belle lumière, bel environnement, qualité juste sur iPhone 15

## Objectif

Deuxième part de [T122](T122-3d-dans-la-ferme.md). Sur le téléphone de Théophane (iPhone 15), la 3D doit être nette, lumineuse et fluide, à toute heure.

## Dépend de

T119.

## Périmètre

- `apps/web/src/ecrans/plan3d/` : lumière, ciel, terrain, serres, qualité. Pas les plants ni le rendu des planches (T122a), ni la caméra (T122c).
- `apps/web/e2e/`, `docs/suivi/`.

## Règles

1. **On planifie de jour** : la 3D s'ouvre dans une belle lumière de jour, quelle que soit l'heure. « Maintenant » montre le vrai ciel, nuit comprise, comme aujourd'hui. Changer de semaine garde la lumière de jour.
2. **Qualité « Auto » juste** : mesurée quand la scène est prête, pas pendant le chargement. Un ancien verdict « Champ » est remesuré. Le mode économie d'énergie (30 images par seconde) ne fait pas perdre la netteté. Un choix manuel est respecté.
3. **Net** : pas de bords crénelés en « Belle » ; définition réglée selon l'écran et ce que la machine tient ; elle baisse pendant un geste si besoin et revient à l'arrêt.
4. **Environnement** : ciel en dégradé avec horizon, herbe qui n'est pas un aplat vert, sol d'allée et de serre crédibles, bâches et vitres avec un léger reflet, ombres douces et stables.
5. Pas de nouvel objet de décor.
6. **Un téléphone Android moyen reste fluide** en « Champ » ; aucune image dessinée quand rien ne change.

## Critères d'acceptation

- [ ] Tests rouges d'abord : ouverture à 21 h de jour, « Maintenant » la nuit, chargement lent puis images rapides, 30 images par seconde régulières, ancien verdict, choix manuel.
- [ ] Ouverture et gestes essayés sous WebKit si possible, sinon le dire.
- [ ] Captures avant/après au format iPhone : jour, « Maintenant » la nuit, serre de près.
