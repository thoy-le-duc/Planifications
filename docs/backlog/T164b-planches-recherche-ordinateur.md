# T164b — Planches : chercher, et mieux profiter de l'ordinateur

**Suite de T164.** Maquettes validées : `docs/maquettes/2026-12-25/` (« Planches-ordinateur », « Planches-telephone »).

**Dépend de** : T164. Normal : affichage seulement. **Périmètre** : `apps/web/src/ecrans/plan/`, la coquille de navigation.

## Règles

1. **Recherche** par culture, variété ou code : le plan va à la planche et la montre ; plusieurs résultats se parcourent ; aucun résultat est dit en toutes lettres.
2. **À l'ordinateur** (1 100 px et plus) : navigation à gauche ; la fiche de la série touchée s'ouvre à droite, sans quitter ni couvrir le plan, avec le dessin de la culture en grand. En dessous, rien ne change.
3. Clavier : tout se fait sans souris ; Échap ferme la fiche et rend le focus.

## Critères d'acceptation

- [ ] Tests rouges d'abord : recherche avec et sans accent, code, plusieurs résultats, aucun ; focus.
- [ ] e2e à 1 440 × 900 : toucher une barre, fiche à droite, plan encore utilisable. Au téléphone : inchangé.
- [ ] Bornes de vitesse et budgets inchangés.
