# T126 — « Vue d'ensemble » part tout de suite (correction de bug)

## Objectif

`apps/web/e2e/vue-3d-camera.e2e.ts` rougit la CI au hasard et bloque les fusions : « Vue d'ensemble » ou « vol 1 » (vers la ferme) durent 768 à 825 ms pour une borne de 750 (600 ms de vol + marge), avec un plancher de 16,7 ms (runs 51151931962 et 51193731150).

Cause : au clic, `meilleureVueDeFerme` (`cadrage.ts`) calcule la vue d'arrivée en 40 à 105 ms (17 azimuts, 3 000 points pour la ferme de T07, des dizaines de relectures et une allocation par point et par passe). Le vol ne part qu'ensuite : la 3D marque un temps d'arrêt. Les vols vers une zone (0,5 ms de calcul) ne sont pas touchés.

## Dépend de

T119.

## Périmètre

- `apps/web/src/ecrans/plan3d/cadrage.ts` et un test unitaire à côté.

## Règles

1. La borne du test e2e ne change pas ; pas de `retry`, pas de test sauté.
2. Les poses calculées sont les mêmes qu'avant.

## Critères d'acceptation

- [ ] `meilleureVueDeFerme` lit chaque point au plus 4 fois par azimut essayé (projection faite une fois) : 17 azimuts, 68 lectures au plus, contre des centaines aujourd'hui.
- [ ] Ferme d'exemple (480 points), écran 16:9 avec réserve 10 % en haut et 15 % en bas : position (102,936 ; 70,542 ; 65,852), cible (54,053 ; −5,339 ; 7,816), azimut 0,7 ; écran 9:16 sans réserve : position (159,872 ; 102,047 ; −42,188), cible (58,456 ; −7,725 ; −0,180).
- [ ] La CI passe sur le fichier de la caméra ; `pnpm verif` passe.

## T126b — le changement de semaine reste fluide

`vue-3d-deroule.e2e.ts` (« image d'un changement de semaine, moyenne » 50 ms) a rougi `main` à 52,3 ms (run 51198623924). Une part du coût : à chaque semaine où une planche se vide ou s'occupe, tout le terrain (prairie, bords, limites) était recalculé. Seule la terre des planches change de couleur : `repeindrePlanches` la repeint, avec les mêmes couleurs qu'un terrain refait. La borne ne change pas.

Périmètre : `terrain-3d.ts`, le composant `Sol` de `Vue3d.tsx`.
