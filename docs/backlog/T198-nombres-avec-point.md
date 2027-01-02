# T198 — Traitement : « 1.200 » n'est plus lu 1,2

**Constat (2 janvier 2027, contre-relecture de T195).** Une surface ou une dose tapée « 1.200 » était lue 1,2 : registre, quantité à verser et stock mille fois trop petits. Défaut ancien.

**Dépend de** : rien. Normal. **Périmètre** : la lecture des nombres d'un traitement, et les lignes dictées qui la partagent (volume d'eau, engrais).

## Règles

1. Un point suivi de trois chiffres après une partie entière autre que 0 est ambigu : refusé, avec « Écrivez 1200 ou 1,2. ».
2. « 1 200 », « 0,75 », « 0.75 » et « 0.125 » sont lus.

## Critères d'acceptation

- [x] Tests rouges d'abord ; rien ne s'enregistre tant que le nombre est ambigu.
