
## T126b — le changement de semaine reste fluide

`vue-3d-deroule.e2e.ts` (« image d'un changement de semaine, moyenne » 50 ms) a rougi `main` à 52,3 ms (run 51198623924). Une part du coût : à chaque semaine où une planche se vide ou s'occupe, tout le terrain (prairie, bords, limites) était recalculé. Seule la terre des planches change de couleur : `repeindrePlanches` la repeint, avec les mêmes couleurs qu'un terrain refait. La borne ne change pas.

Périmètre : `terrain-3d.ts`, le composant `Sol` de `Vue3d.tsx`.
