# T155 — Pérennes : cas rares après un arrachage — critique

**Dépend de** : T154. Restes de sa relecture critique (24 décembre), tous sans perte de données.

1. **Conflit selon le jour de saisie** (`packages/core/src/plantation/calculs.ts:42`, `apps/web/src/ecrans/plan/calculs.ts:397`) : le formulaire compte « en terre » depuis aujourd'hui, Planches depuis `cree_le`, qui devient l'heure du serveur à la synchro. Une même règle des deux côtés, avec la date de saisie du téléphone. Exemples : saisie en mars, corrigée « en 2026 » en décembre, série de juin → conflit aux deux endroits ; prévue en mars pour septembre, puis « en 2026 » → pas de faux conflit au printemps.
2. **Deux téléphones** : B arrache R1 le 10 ; A, hors ligne, arrache tout au 5. La fin de R1 devient le 5 et sa copie reste datée du 10. À signaler et à accorder.
3. **Campagnes** : la partie arrachée n'a plus celles de l'origine ; la 3D d'une année passée n'y montre pas les récoltes. À traiter avec le ticket qui ouvrira les campagnes.
4. « Arraché puis replanté » dans la même phrase affiche un avertissement de trop.
5. **« Seulement celle-ci »** : corriger l'année d'une partie arrachée ne voit ni les campagnes restées sur l'origine, ni les traitements de la même année. Prévenir.
6. **Place reprise par un autre téléphone hors ligne** : « Annuler l'arrachage » ne le voit qu'après coup, dans Planches. Le signaler à la synchro.
7. **Lien avec l'origine** : si réunir deux parties devient utile, l'enregistrer à la séparation (colonne facultative). Jamais une déduction : la relecture de T154 a montré qu'elle réunissait deux plantations distinctes.

8. **Traiter une pérenne sans campagne** (T143b) : le traitement s'écrit sans série ni campagne, rattaché à ses planches seulement ; le registre retrouve la culture par l'occupation. À revoir avec le ticket qui ouvrira les campagnes.

## Critères d'acceptation

- [ ] Un test rouge par point, avec ses dates.
