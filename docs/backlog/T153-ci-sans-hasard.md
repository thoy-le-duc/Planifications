# T153 — Une CI qui ne rougit que pour de vraies raisons

**Constat (24 décembre).** En une journée, la CI a rougi sur une dizaine de mesures de temps différentes. Preuve que la machine y est pour beaucoup : la PR #364, **sans une ligne de code**, a rougi sur `plan.e2e.ts:356` (une réouverture à 491 ms pour 450). Même chose le soir : `main` 6de7a45b a rougi sur un saut de caméra (`vue-3d-camera.e2e.ts:589`, 110 ms pour 100), alors que le même code venait de passer au vert sur la branche. Le défilement du plan (`plan-performances.e2e.ts:160`) a rougi deux fois : sur `main` d04bba2b, une fusion qui ne changeait que des tests, puis sur T152 (7f662841). Chaque rouge coûte 20 minutes et masque les vrais.

**Dépend de** : rien. Normal, mais touche l'arbitre : accord de Théophane avant toute borne changée.

## Règles

1. Une PR qui ne change que `docs/**` ou des `.md` hors code ne lance pas les mesures ; « CI verte » reste obligatoire et le dit. Le moindre fichier de code relance tout.
2. Chaque mesure de temps écrit aussi l'état de la machine : un calcul témoin, sans rapport avec l'appli, chronométré avant et après l'essai.
3. Avec deux semaines de relevés, proposer à Théophane une règle, par exemple comparer à la version de `main` sur la même machine, au lieu d'une durée fixe. **Aucune borne relevée, aucun essai retiré, aucune reprise automatique dans ce ticket.**

## Critères d'acceptation

- [ ] Une PR de documentation passe au vert sans e2e ; une PR mixte lance tout (testé sur le script de tri).
- [ ] Le témoin apparaît dans le résumé de chaque essai de vitesse.
