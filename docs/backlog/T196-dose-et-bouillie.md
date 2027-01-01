# T196 — Calculer la quantité de produit et la bouillie

**Demande de Théophane (1er janvier 2027)** : « Ça doit adapter la dose par rapport aux surfaces traitées. Avec volume de bouillie, grammes ou litres. Délai avant récolte. »

**Constat.** La saisie connaît la dose, la surface et le délai, mais ne calcule pas ce qu'il faut verser. Le volume de bouillie n'existe nulle part dans l'appli.

**Dépend de** : T188. Normal : calcul et affichage. Si le volume de bouillie doit être gardé au registre, le dire avant de coder : c'est un changement de données. **Périmètre** : `packages/core/src/phyto/`, `apps/web/src/ecrans/aujourdhui/traitement/`.

## Règles

1. **Le code calcule, jamais l'IA.** Quantité = dose par hectare × surface ÷ 10 000, en entiers (millilitres ou grammes). Exemple : 16 L/ha sur 300 m² = 480 mL.
2. Volume de bouillie par hectare saisi une fois, proposé ensuite. Exemple : 500 L/ha sur 300 m² = 15 L d'eau et de produit ; avec une cuve de 10 L, deux remplissages : 320 mL pour 10 L, 160 mL pour 5 L.
3. Une dose par hectolitre se calcule sur le volume de bouillie. Une unité inconnue, ou une surface inconnue : pas de chiffre, et c'est dit.
4. Dose maximale de l'usage e-phy dépassée : averti avant d'enregistrer, avec les deux chiffres.
5. Affiché en gros avant « Enregistrer » : quantité de produit, volume, nombre de cuves, récolte permise à partir du jour J.
6. Le calcul suit la surface des planches cochées. Rappel à l'écran : l'étiquette fait foi.

## Critères d'acceptation

- [ ] Tests rouges d'abord, avec les exemples ci-dessus ; petites surfaces, kilos et litres, arrondis, aucun nombre à virgule flottante.
- [ ] Hors ligne, au téléphone, à 360 px.
