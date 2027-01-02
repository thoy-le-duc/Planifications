# T191 — Les essais de vitesse qui rougissent au hasard

**Constat (31 décembre 2026).** Plusieurs passages de CI ont rougi sur des essais de vitesse sans lien avec le changement testé, puis verdi au passage suivant. Chaque rouge bloque une fusion.

**Dépend de** : rien. Normal. **Périmètre** : `apps/web/e2e/`, l'appli là où une vraie lenteur est trouvée.

| Essai | Relevé | Borne | Où |
| --- | --- | --- | --- |
| `vue-3d-deroule` (lecture de la saison, CPU ×4) | 53,3 et 53,7 ms par image | 50 | run 53023635865 (#407), run 53029313859 (`main`) |
| `serre-fiche` (fiche « Serre ou tunnel », CPU ×4) | 461 ms | 300 | run 53023619792 (`main`) |
| `vue-3d-soleil` (tâche longue) | 51 à 65 ms | 50 | machine de la boucle, `main` compris ; vert en CI |
| `import` (tâche longue) | 335 ms | 75 | run 52771358156, 2e passage (#405) |
| `plan-performances` (défilement) | 2 manches fautives sur 2 | 1 | même run |
| `plan-performances` (défilement), de nouveau | 2 manches fautives sur 3, vert à la relance | 1 | run 53226229521 (#420), 2 janvier |
| liste « Produit » d'un traitement, grande ferme (T195) | 332 à 401 ms sur la machine de la boucle ; verte en CI | 300 ms | marge mince |
| `vue-3d-arrivee`, « pendant la lecture » | 0 véhicule, lu trop tôt | — | machine de la boucle |

`vue-3d-deroule` d'abord : deux rouges le même soir, à 7 % de la borne.

## Règles

1. Pour chacun, dire si c'est l'appli ou la mesure, preuve à l'appui. Si le maraîcher peut le sentir, l'appli se corrige.
2. Aucune borne relevée, aucun essai retiré ni affaibli. Une lecture faite trop tôt attend un vrai signal.
3. Mesurer aussi la 3D en pleine saison (chiffres dans T190, « Mesures ») : mi-décembre, le jour figé des essais, n'est pas le pire cas.

## Critères d'acceptation

- [ ] Cause écrite pour chaque ligne du tableau.
- [ ] `vue-3d-deroule` : 20 passages sous la borne, processeur ralenti ×4, marge écrite dans la PR.
