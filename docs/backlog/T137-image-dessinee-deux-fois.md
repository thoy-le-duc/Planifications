# T137 — 3D : une image dessinée deux fois, rarement

**Constat (24 décembre).** Sur `main` ce1a8ecb (run 51468645903), `vue-3d-fraises-pres.e2e.ts` a compté 30 appels de dessin et 47 166 triangles sur une image, pour 24 et 36 000 permis. Les douze autres passages relevés, avant et après, donnent 19 à 21 appels et 31 000 triangles environ. L'écart (11 appels, 15 740 triangles) ressemble à un second rendu dans la même image. Pistes : bascule automatique de qualité pendant le vol (nouvelle toile, T136), pièce compilée puis montrée (T135), carte d'ombres.

**Second constat, même zone (24 décembre au matin).** `vue-3d-arbres.e2e.ts` (démo, téléphone) dépasse sa borne de JavaScript par image, 95e centile, 8 ms : 13,9 et 10,1 ms (T135), 9,7 ms (T128), puis 11,9 ms sur `main` 4c09524d (run 51529029435), sur un code 3D déjà passé vert. Médiane correcte : quelques images coûtent trop cher. `main` est rouge pour cette raison.

## Critères d'acceptation

1. Reproduire exprès (bascule de qualité ou arrivée d'une pièce pendant un vol), test rouge.
2. Jamais deux rendus complets dans la même image, sauf le passage voulu de l'ancienne toile à la nouvelle, alors écrit et borné.
3. Bornes et tests existants inchangés.
4. `vue-3d-arbres` : trouver ce que font les images chères (profil), le corriger dans l'appli, et tenir la borne de 8 ms à 20 passages de suite, CPU ralenti, avec la marge mesurée écrite dans la PR. Sans relever la borne ni relancer la CI jusqu'au vert.

## Fait le 24 décembre (PR #359), et ce qui reste

- **Fait** : la relecture des journaux de compilation, qui faisait attendre la carte graphique à la première image de chaque programme, est coupée en ligne. 20 passages sur 20 sous la borne sans ralentissement (1,9 à 3,3 ms).
- **Reste, critères 1 et 2** : le double rendu n'a pas été reproduit en 40 passages (21 appels au plus).
- **Reste, critère 4** : processeur ralenti ×4, le 95e centile est à 9,9 ms de médiane (18,6 au pire) pour 8. Pistes : `getUniforms`, qui attend aussi la carte à la première image, à faire au calme ; `data-arbres` annoncé alors que le décor est encore caché.
