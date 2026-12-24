# T134 — Le vol de la caméra tient sa durée, avec de la marge

**Pourquoi.** `vue-3d-camera.e2e.ts:375` (grande ferme de T07, ordinateur) : cinq vols de 600 ms au plus, 150 ms de marge, borne 750 ms. Relevé en CI le 23 décembre : 647, 662, 725, 734, 739 et 760 ms. Une branche sans rapport est devenue rouge.

**Objectif.** Le vol démarre dès le geste et finit à l'heure : au plus 50 ms de plus que sa durée prévue, sur une machine lente comme sur une rapide.

## Critères d'acceptation

1. Mesurer d'abord où partent les 50 à 160 ms en trop : attente avant la première image, dernière image, calcul de la vue d'arrivée, préparation des plants, nouvel état React.
2. À charge égale (au moins 5 passages alternés), le dépassement moyen au-delà de 600 ms est divisé par deux au moins.
3. La fin du vol se règle sur l'horloge, pas sur un nombre d'images : une image lente ne rallonge pas le vol.
4. Borne, marge et tests existants inchangés. Aucun saut visible au départ ni à l'arrivée.
5. Valable aussi pour « Voir de près » et « Remonter » (T122c).
