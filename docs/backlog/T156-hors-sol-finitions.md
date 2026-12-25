# T156 — Hors-sol : finitions de la conversion — critique

**Dépend de** : T152. Restes de sa contre-relecture (25 décembre), sans perte de données.

1. `apps/web/src/ecrans/dicter/ecrire.ts:147` : si la planche change d'unité entre la relecture et l'écriture, la dictée est convertie sans le dire. Refuser à l'écriture ; ne convertir qu'à l'annulation.
2. `FormulaireSerie.tsx:518`, `EcranPlantation.tsx:115`, `EcranImport.tsx:419` : un refus d'unité affiche « la base du téléphone a refusé l'écriture ». Afficher la phrase de `phraseDUnite`.
3. `serie/ecritures.ts:350,413` : annuler une annulation convertie dit à tort « modifié entre-temps » ; dire aussi la conversion quand une ligne est laissée.
4. Retour en planche hors ligne avant toute synchro : sans historique, 2,5 m peuvent revenir en 2 ou 3 m. Le dire dans l'aperçu.
5. Coût de la porte (`packages/sync/src/unites.ts`) : deux lectures de toutes les occupations à chaque série écrite, 150 à 250 ms estimés sur téléphone. Mesurer, puis ne lire que les planches touchées.
6. Un e2e au téléphone pour « Revenir en planche ».

## Critères d'acceptation

- [ ] Un test rouge par point. Écriture d'une série mesurée sur la grande ferme, CPU ×4.
