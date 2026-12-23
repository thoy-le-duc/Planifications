# T132 — Le déroulé de la saison reste fluide avec les vraies cultures (`main` rouge)

**Pourquoi.** Depuis T122a, `vue-3d-deroule.e2e.ts:178` (T07 placée, CPU ×4, 4 semaines par seconde) échoue sur `main` : image d'un changement de semaine à 53,6 puis 65,4 ms en moyenne pour 50 permis (runs 51317473690, 51320624835, 51325201609). Passé une fois à 33,5 ms sur une machine rapide (51326884111). T126b l'avait ramenée à 39,3 ms avant T122a.

**Objectif.** Un changement de semaine redevient nettement plus léger, cultures comprises.

## Critères d'acceptation

1. À charge égale, moyenne du changement de semaine ramenée à 70 % au plus de celle de `main` actuel (au moins 5 passages alternés avant et après, chiffres dans la PR).
2. Borne de 50 ms, autres bornes, budgets et tests existants inchangés.
3. Les cultures affichées sont les mêmes qu'avant, semaine par semaine : test sur les données des instances, avant et après un pas, et en revenant en arrière.
4. Rien n'est calculé à l'avance au démarrage de la 3D qui retarde son ouverture.

## Pistes (à mesurer avant de toucher)

Ne refaire que les planches dont la culture ou la croissance change ; réutiliser les tampons ; ne pas renvoyer toute la mémoire à la carte graphique ; étaler le travail sur plusieurs images si l'état affiché reste juste. Voir `rendu-cultures.ts`, `peuplement.ts`, `partages.ts`, `deroule-plants.ts`, `Vue3d.tsx`.
