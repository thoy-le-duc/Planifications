# T162 — Récolte : une question quand la quantité étonne

**Demande de Théophane (25 décembre).** Une virgule oubliée ou un zéro de trop passe sans un mot : seule limite aujourd'hui, 100 000 (`PLAFONDS_SAISIES.recolteQuantite`).

**Dépend de** : T161 (même écran). Normal : rien n'est refusé, aucun changement de base. **Périmètre** : `packages/core/src/saisies/` (la règle), le pavé de récolte d'Aujourd'hui, et la récolte dictée (`apps/web/src/ecrans/dicter/`).

## Règles

1. **Calcul déterministe**, dans le cœur. Attendu pour toute la culture = `rendementAttendu` de l'instantané de la série × mètres occupés (ou plants). Pérenne : `rendementParPlantParAn` × plants.
2. On demande confirmation quand le **total récolté, saisie comprise, dépasse 3 fois l'attendu**. Exemple : 3 kg/m sur 30 m → 90 kg attendus. Total de 270 kg : rien. 271 kg : question.
   **Précision (relecture)** : on demande quand **cette saisie fait franchir** le seuil (total d'avant ≤ 3 fois l'attendu, total avec elle > 3 fois). Si le total d'avant dépassait déjà, la règle 3 s'applique à la saisie. Exemple : 90 kg attendus, 275 kg déjà notés, plus grosse cueillette 40 kg → 45 kg : rien ; 401 kg : question.
3. Sans rendement utilisable (absent, ou autre unité que la récolte) : on compare à la plus grosse récolte déjà notée de cette culture, dans la même unité. Question au-delà de 10 fois. Exemple : 12 kg au plus → question à partir de 120,01 kg. Ni l'un ni l'autre : aucune question, rien n'est inventé.
4. Récoltes annulées ou corrigées : seules comptent celles en vigueur. Comparaisons en entiers (centièmes), jamais en virgule flottante.
5. **Jamais un refus.** « 800 kg de carottes sur 30 m : c'est bien ça ? » avec « Oui, c'est ça » et « Corriger ». Corriger garde le pavé et la quantité. Pas de seconde question pour la même saisie (même quantité, unité et culture, après « Corriger » comme après « Oui ») ; le délai avant récolte, lui, se redemande toujours.
6. Un délai avant récolte passe d'abord ; les deux questions tiennent dans un seul écran de confirmation.
7. Hors ligne, et sans ralentir « Valider » : si le total n'est pas lisible, la récolte s'écrit sans question.

Les seuils (3 et 10) sont des valeurs de départ, réunies en un seul endroit : à ajuster avec Théophane après usage. Trop de questions, et plus personne ne les lit.

## Critères d'acceptation

- [x] Tests rouges d'abord : les exemples chiffrés des règles 2 et 3, à la limite exacte ; unité différente ; récolte annulée ; pérenne ; aucune référence.
- [x] Au pavé et à la voix, même règle, même question.
- [x] e2e au téléphone : question, « Corriger », puis « Oui, c'est ça ».
