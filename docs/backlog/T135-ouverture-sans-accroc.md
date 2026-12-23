# T135 — La 3D s'ouvre sans accroc : les trajets se calculent par petits morceaux

**Pourquoi.** Sur `main` après T133, `vue-3d-deroule.e2e.ts:178` a mesuré 309 ms sur la première semaine (run 51420622180), les sept autres entre 25 et 58 ms : moyenne 71 ms pour 50. Le même code avait passé à 22 et 27 ms. Soupçon à vérifier : le morceau chargé après la première image arrive pendant la lecture, et calcule la circulation, les lampadaires et la voirie d'un seul bloc.

**Objectif.** Rien de ce qui arrive après la première image ne bloque l'écran plus de 50 ms, processeur ralenti ×4 compris.

## Critères d'acceptation

1. Mesurer d'abord : ce qui s'exécute à l'arrivée du morceau, étape par étape, en CPU ×4 sur T07 avec ses routes.
2. Aucune tâche de plus de 50 ms à l'arrivée du morceau (CPU ×4), sur T07 et sur `ferme-240`. Découper sur plusieurs temps libres, ou calculer hors du fil principal si c'est plus simple.
3. Un e2e retarde exprès l'arrivée du morceau pendant la lecture : la moyenne du changement de semaine reste sous 50 ms, aucune image au-delà de 150 ms (100 au départ : la mesure touchait la borne, 67 à 100 ms contre 317 à 400 avant).
4. Mêmes trajets qu'avant pour une même ferme. Fermer la 3D pendant le calcul l'arrête.
5. Aucune borne, budget ni test existant relevé ou affaibli.
