# T158 — Remplir les planches : finitions — critique

**Dépend de** : T144. Restes de sa contre-relecture (25 décembre).

1. `apps/web/src/ecrans/serie/FormulaireSerie.tsx:539` : série « 100 plants dits, 20 sans place » ; changer seulement la variété perd le nombre dit, les plants sans place et la densité tapée. Les reporter (`reporterPlantsNotes`).
2. Même ligne : changer d'itinéraire garde la densité tapée pour l'ancien. La redemander.
3. Ligne 565 : 40 pains à 8 = 320 ; l'itinéraire passe à 10 par pain ; rouvrir et enregistrer garde 320 au lieu de 400. Ne garder l'ancien nombre que s'il a été dit et que les plants par pain n'ont pas changé.
4. Un téléphone d'avant qui change les planches laisse un « 100 dits » périmé. Le détecter à l'ouverture.
5. `parcellaire/ecritures.ts:447` et `459` : « 2 cultures » pour une série en deux morceaux.
6. La bande « pris / libre » dans le détail d'une planche de Planches (2D), chargée à la demande.

## Critères d'acceptation

- [ ] Un test rouge par point.
