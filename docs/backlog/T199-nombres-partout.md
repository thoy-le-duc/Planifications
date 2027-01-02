# T199 — Une seule façon de lire un nombre, dans toute l'appli

**Constat (2 janvier 2027, T198).** « 1.200 » est encore lu 1,2 ailleurs : chaque écran a sa propre fonction.

**Dépend de** : T198. Normal. **Périmètre** : les champs ci-dessous, et une fonction commune dans `packages/core`.

À corriger, dans cet ordre :

1. quantité récoltée corrigée dans une dictée (`dicter/LigneDictee.tsx:418`) ;
2. irrigation à la main : volume, EC, pH (`SaisieIrrigation.tsx`) ; quantité d'engrais (`SaisieFertilisation.tsx`) ;
3. recettes de fertirrigation, teneurs des engrais, dose maximale d'une fiche phyto (`EcranProduitsPhyto.tsx`) ;
4. parcellaire : longueur, largeur, pains (`parcellaire/regles.ts`) ; débit des vannes (`EcranVannes.tsx`) ;
5. série : longueur occupée (`serie/calculs.ts`) ; itinéraires : écartement, croissance ;
6. placement : fiche serre, duplication, import de plan.

À vérifier : le nombre de plants. Le pavé de récolte n'a que la virgule : rien à faire.

À décider, à part : l'import CSV (`core/import/normalisation.ts`), où le point peut être une vraie décimale. Montrer la valeur lue plutôt que refuser.

## Critères d'acceptation

- [ ] Tests rouges d'abord, un par champ ; même message partout.
- [ ] Un test échoue si un nouvel écran relit un nombre à sa façon.
