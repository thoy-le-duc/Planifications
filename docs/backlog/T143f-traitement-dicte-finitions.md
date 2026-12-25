# T143f — Dicter un traitement : finitions — critique

**Dépend de** : T143b. Restes de son contrôle final (25 décembre, 83 phrases, aucun bloquant).

1. « Traité les tomates à 2 litres hectare…, puis récolté 3 kilos de fraises » bloque sur « dose manquante » alors que la dose est dite. **Fait dans T143d** : chaque geste ne lit que sa partie de la phrase.
2. `packages/core/src/dictee/explication.ts`, mots vides : retirer « produit » ; « une » après « planche 2 et » désigne la planche 1.
3. « J'ai relu, rien d'autre à noter » couvre d'un coup les mots inconnus **et** les écarts reconnus (« Planche 2 : dite, et dans aucune ligne », planches échangées). Un geste séparé pour les écarts reconnus.
4. « Poudré », « de bonne heure », « environ », « 5 passages » demandent une relecture pour rien.
5. Pérenne sans campagne : pas d'avis « récolte interdite » (voir T155).
6. Unité préférée de la ferme (dose par hectare, par litre, quantité totale), en premier à l'écran : attend la réponse de Théophane.

## Critères d'acceptation

- [ ] Les phrases du point 1 et du point 4 en un tap ; la table de T143b reste verte sans retrait.
