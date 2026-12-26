# T161 — Récolter : toute culture en place se choisit

**Demande de Théophane (25 décembre).** Au pavé de récolte d'Aujourd'hui, on ne peut pas noter la récolte d'une culture hors de sa période prévue.

**Constat (code).** `enRecolte` (`apps/web/src/ecrans/aujourdhui/calculs.ts`) recule le **début** de récolte quand la plantation a eu du retard, mais garde la **fin** prévue d'origine. Une culture plantée trois semaines en retard quitte donc la liste trois semaines trop tôt. Récoltée en avance, elle n'y est pas encore. La voix n'a pas cette limite.

**Dépend de** : T157 (mêmes fichiers ; attendre sa fusion). Normal : la récolte s'écrit comme aujourd'hui, sans changement de base ni de synchro. **Périmètre** : `apps/web/src/ecrans/aujourdhui/` et ses essais.

## Règles

1. La période de récolte suit le réel **au début comme à la fin** : le début par `appliquerRealises`, la fin par la seule règle de T157 (`periodeOccupation` : un retard de plantation la recule ; planter ou récolter tôt ne la raccourcit pas). Exemple : récolte prévue du 1er au 30 juin, plantation notée 21 jours en retard → du 22 juin au 21 juillet.
2. Le pavé propose d'abord les récoltes en cours, comme aujourd'hui, puis un bouton **« Autre culture »** : toutes les cultures en place ce jour (série plantée ou semée en place et pas arrachée, pérenne pas arrachée), avec recherche par nom et code de planche.
3. Une culture dont la fin de récolte est passée sans arrachage noté reste dans « Autre culture ». Une culture encore en pépinière, supprimée ou arrachée n'y est pas.
4. Aucune récolte en cours : la liste « Autre culture » s'ouvre directement, au lieu d'un écran sans issue.
5. Mêmes règles ensuite : délai avant récolte, planches, unité, annulation, hors ligne.

## Critères d'acceptation

- [x] Tests rouges d'abord : exemple de la règle 1 ; récolte 10 jours en avance ; fin dépassée ; pépinière et culture arrachée absentes ; pérenne hors campagne.
- [x] Une culture sous délai avant récolte, choisie par « Autre culture », montre la même alerte.
- [x] e2e au téléphone, hors ligne : « Autre culture », quantité, valider, annuler. Cibles d'au moins 56 px.
- [x] L'ouverture d'Aujourd'hui sur la grande ferme ne ralentit pas (bornes inchangées).

## Hors périmètre

La question sur une quantité étonnante (T162).
