# T188 — Suites de l'écran Planches refait

Relevé à la relecture de T164 (26 décembre). **Dépend de** : T164. Normal. **Périmètre** : `apps/web/src/ecrans/plan/`, `apps/web/e2e/`.

## Critères d'acceptation

1. **Mètres libres sans promesse fausse** : une planche peut-être encore occupée (`place.aVerifier`, arrachage jamais noté) n'est pas comptée comme libre ; ses mètres sont dits à part (« dont … à vérifier ») ou exclus.
2. Les mètres s'additionnent en centimètres entiers, puis s'arrondissent une seule fois : dix planches avec 10 cm libres donnent 1 m, pas 0.
3. Fermer la liste « Cultures en retard » (bouton ou Échap) rend le focus au bouton « N en retard ».
4. `plan-relecture.e2e.ts` (C6) place la barre étroite avec `LARGEUR_SEMAINE_PX`, plus avec 36 px par semaine, et vérifie qu'elle est bien à l'écran.
5. `plan.e2e.ts` vérifie la couleur réellement peinte des barres, plus seulement la variable `--bande`.

Visible dans l'appli : le chiffre « m libres » de chaque zone (capture avant et après).
