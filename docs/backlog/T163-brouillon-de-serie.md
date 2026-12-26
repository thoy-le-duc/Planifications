# T163 — Ne plus perdre une série commencée

**Demande de Théophane (25 décembre).** « Fermer » ou Échap dans le formulaire d'une série jette tout, sans question (`FormulaireSerie.tsx`). Un appel au milieu de la saisie, et on recommence.

**Dépend de** : T157 (mêmes fichiers ; attendre sa fusion). Normal : le brouillon reste sur le téléphone, rien n'entre dans le plan ni dans la synchro. **Périmètre** : `apps/web/src/ecrans/serie/`, `apps/web/src/donnees/` (clé et effacement), et le bouton « Nouvelle série » de Planches.

## Règles

1. **Nouvelle série** : ce qui est saisi se garde au fil de la frappe, sur ce téléphone, par compte et par ferme. Fermer, changer d'onglet, recharger ou couper l'appli ne perd rien.
2. À la réouverture, le formulaire revient rempli, avec une ligne : « Reprise de ta saisie de 14 h 05 » et **« Repartir de zéro »**, en un tap. Aucune question à la fermeture.
3. Un seul brouillon, le dernier. Ouvrir « Planter ici » ou « Planter à la suite » sur une planche : c'est cette planche qui compte ; le brouillon est proposé, jamais appliqué tout seul.
4. Le brouillon s'efface après « Planifier la série », « Repartir de zéro », ou au bout de 7 jours.
5. Tout est recalculé et revérifié à la reprise (places, conflits, rotation) : la ferme a pu changer. Une culture ou une planche disparue est retirée et nommée.
6. **Modification d'une série existante** : pas de brouillon (la série a pu changer ailleurs). Fermer avec un changement non enregistré demande « Garder mes changements ? » : Enregistrer, Abandonner, Continuer.
7. Vie privée : la clé s'ajoute à `CLES_CONNUES` et s'efface avec la ferme quittée et à la déconnexion. Stockage plein ou refusé : le formulaire marche comme aujourd'hui.

## Critères d'acceptation

- [x] Tests rouges d'abord : fermer puis rouvrir ; recharger ; autre compte, autre ferme ; planche disparue ; 7 jours ; stockage refusé ; modification fermée avec et sans changement.
- [x] e2e au téléphone, hors ligne : moitié de saisie, rechargement, reprise, planifier, plus de brouillon.
- [x] L'ouverture du formulaire ne ralentit pas (bornes inchangées).

## Hors périmètre

Les autres formulaires (itinéraire, traitement, parcellaire) : à suivre si celui-ci convient.
