# T155 — Pérennes : cas rares après un arrachage — critique

**Dépend de** : T154. Restes de sa relecture critique (24 décembre), tous sans perte de données.

1. **Conflit selon le jour de saisie** (`packages/core/src/plantation/calculs.ts:42`, `apps/web/src/ecrans/plan/calculs.ts:397`) : le formulaire compte « en terre » depuis aujourd'hui, Planches depuis `cree_le`, qui devient l'heure du serveur à la synchro. Une même règle des deux côtés, avec la date de saisie du téléphone. Exemples : saisie en mars, corrigée « en 2026 » en décembre, série de juin → conflit aux deux endroits ; prévue en mars pour septembre, puis « en 2026 » → pas de faux conflit au printemps.
2. **Deux téléphones** : B arrache R1 le 10 ; A, hors ligne, arrache tout au 5. La fin de R1 devient le 5 et sa copie reste datée du 10. À signaler et à accorder.
3. **Campagnes** : la partie arrachée n'a plus celles de l'origine ; la 3D d'une année passée n'y montre pas les récoltes. À traiter avec le ticket qui ouvrira les campagnes.
4. « Arraché puis replanté » dans la même phrase affiche un avertissement de trop.

## Critères d'acceptation

- [ ] Un test rouge par point, avec ses dates.
