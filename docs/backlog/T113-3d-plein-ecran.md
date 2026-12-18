# T113 — 3D plein écran : la ferme occupe l'écran, les commandes se rangent

## Objectif

Théophane, le 18 décembre : « la 3D est dégueulasse ». Captures du jour (téléphone Pixel 7, démo) : la 3D n'occupe qu'un tiers bas de l'écran, sous le bandeau « Planches » et sept rangées de commandes (année, Nouvelle série, Retour au plan, semaine, Maintenant, heure, Lecture, vitesse, Prévu seul, Vue d'ensemble, Filtres, Modifier le plan, bandeau « Essayez… », Irrigation). La caméra regarde de travers, les serres sont coupées en bas, les étiquettes (« Serre M1 », « Tunnel 2 », « … fraises ») se chevauchent et cachent les serres. Une bulle « Heure ne » s'affiche à moitié cachée en haut à gauche.

**Ce ticket ne touche pas au rendu des objets** (T101 est fait, T102 viendra) : il donne à la 3D la place, le cadrage et la lisibilité.

## Dépend de

T101.

## Périmètre

- `apps/web/src/ecrans/plan3d/` (Vue3d, Etiquettes3d, cadrage, panneaux de commande, CSS).
- `apps/web/src/ecrans/plan/EcranPlan.tsx` seulement pour l'entrée et la sortie de la 3D.
- e2e de la 3D si les sélecteurs changent (sans affaiblir ce qu'ils vérifient).
- `docs/backlog/README.md`, `docs/journal.md`, `docs/suivi/` (captures avant et après).

## Règles

1. **Plein écran** : en 3D, la scène occupe toute la hauteur entre le haut de l'écran et la barre d'onglets du bas. Le bandeau « Planches » et les commandes du plan (année, Nouvelle série) sont masqués ; un bouton « ‹ Plan » flottant, en haut à gauche, ramène au plan.
2. **Une barre fine en bas de la scène**, par-dessus la 3D, semi-transparente : Lecture/Pause, le curseur de semaine avec « S51 », et un bouton « Plus » qui ouvre un tiroir avec le reste (heure et « Maintenant », vitesse, Prévu seul, Filtres, Vue d'ensemble, Irrigation, Modifier le plan, qualité). Boutons d'au moins 44 px, utilisables au gant.
3. **Cadrage à l'ouverture** : vue de trois quarts (environ 35 à 45° au-dessus de l'horizon) qui englobe tout ce qui est placé, avec une marge, sans rien couper ; « Vue d'ensemble » y revient.
4. **Étiquettes lisibles** : petites (taille du texte courant), jamais superposées : quand deux se chevauchent à l'écran, la plus lointaine se cache. Elles ne masquent pas le bâtiment qu'elles nomment (posées au-dessus du toit).
5. **Bulle « Heure ne »** : supprimée ou affichée entière, au bon endroit.
6. Le bandeau « Essayez : ajoutez une serre… » de la démo se ferme d'un tap et ne mange plus la scène.
7. Rien ne ralentit : budgets de temps et de poids inchangés (relever un budget se justifie dans la PR).

## Critères d'acceptation

- [ ] Tests (rouges d'abord) : cadrage qui englobe tous les bâtiments placés sur la ferme de démo ; règle de masquage des étiquettes qui se chevauchent ; la barre et le tiroir exposent toutes les commandes d'avant (aucune perdue).
- [ ] e2e : sur téléphone, la scène 3D occupe au moins 75 % de la hauteur visible.
- [ ] Captures avant et après (Pixel 7, démo) dans `docs/suivi/` et dans la PR.
- [ ] `pnpm verif` passe en entier.
