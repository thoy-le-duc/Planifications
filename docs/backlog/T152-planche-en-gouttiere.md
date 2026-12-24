# T152 — Déclarer des fraises hors-sol sans rien perdre — critique

**Constat (24 décembre, T146).** Pour voir ses fraises en hauteur, il faut que la planche soit une « gouttière ». Aujourd'hui :
- passer une planche **déjà cultivée** en gouttière garde la série, mais l'occupation reste en mètres, sans nombre de places. L'appli lit alors zéro place (`apps/web/src/ecrans/plan/calculs.ts:376-379`) : conflits et place libre faux. Ce changement est déjà possible dans le parcellaire, sans avertissement ;
- passer la serre entière en `hors_sol` fait perdre son type d'abri et une partie de ses équipements.

**Dépend de** : T146. **Critique** : modifie des occupations réelles, base et synchro.

## Règles

1. « Fraises hors-sol ? Le déclarer », dans la fiche de planche (gérant) : une ou plusieurs planches de la zone d'un coup, nombre de pains proposé et modifiable, plants par pain. Rien n'est deviné en silence.
2. Les occupations en cours et à venir passent en places, **dans la même écriture** que la planche ; les passées gardent leur trace. Aperçu avant de valider, annulable en entier.
3. L'abri ne change pas : une serre reste une serre.
4. Le même garde-fou s'applique dans la fiche du parcellaire et côté serveur : plus aucun chemin ne laisse une gouttière cultivée sans places.
5. Les gouttières déjà dans ce cas sont signalées avec la même proposition, jamais corrigées toutes seules.

## Critères d'acceptation

- [ ] Tests rouges d'abord : planche cultivée, plusieurs séries, place libre et conflits justes après conversion, annulation, équipier refusé, autre ferme refusée.
- [ ] e2e au téléphone : du bouton jusqu'aux fraises vues en hauteur dans la 3D.
