# T172c — Récolter en images

**Suite de T172** (règle 6). **Demande de Théophane (25 décembre)** : distinguer les variétés d'un coup d'œil. Maquette validée : `docs/maquettes/2026-12-25/Recolter-telephone.png`.

**Dépend de** : T161, T172 ; après T176 et T182 (mêmes fichiers). Normal : même saisie, autre présentation. **Périmètre** : `apps/web/src/ecrans/aujourdhui/Recolte.tsx` et son style.

## Règles

1. Le choix de la culture devient une grille de deux colonnes : dessin en grand (celui de la variété, T172b), variété, espèce, code de planche.
2. Mêmes cultures et même ordre que T161 : récoltes en cours, puis « Autre culture ». Même délai avant récolte, mêmes confirmations.
3. Un tap ouvre le pavé directement : pas de geste de plus qu'aujourd'hui. Le « Peser » de la maquette n'est gardé que s'il n'en ajoute pas.
4. Le texte seul suffit : dessin absent ou pas encore chargé, la carte reste lisible et touchable.

## Critères d'acceptation

- [ ] Tests rouges d'abord : ordre, « Autre culture », deux variétés de la même espèce, une série sur plusieurs planches.
- [ ] e2e au téléphone, hors ligne : au moins 6 cultures visibles à 390 × 844 ; même nombre de gestes qu'avant.
