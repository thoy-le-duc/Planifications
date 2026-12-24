# T137 — 3D : une image dessinée deux fois, rarement

**Constat (24 décembre).** Sur `main` ce1a8ecb (run 51468645903), `vue-3d-fraises-pres.e2e.ts` a compté 30 appels de dessin et 47 166 triangles sur une image, pour 24 et 36 000 permis. Les douze autres passages relevés, avant et après, donnent 19 à 21 appels et 31 000 triangles environ. L'écart (11 appels, 15 740 triangles) ressemble à un second rendu dans la même image. Pistes : bascule automatique de qualité pendant le vol (nouvelle toile, T136), pièce compilée puis montrée (T135), carte d'ombres.

## Critères d'acceptation

1. Reproduire exprès (bascule de qualité ou arrivée d'une pièce pendant un vol), test rouge.
2. Jamais deux rendus complets dans la même image, sauf le passage voulu de l'ancienne toile à la nouvelle, alors écrit et borné.
3. Bornes et tests existants inchangés.
