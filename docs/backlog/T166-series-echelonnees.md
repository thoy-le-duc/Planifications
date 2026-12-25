# T166 — Semis échelonnés : « 4 fois, tous les 15 jours »

**Demande de Théophane (25 décembre).** Créer plusieurs séries décalées d'un coup, au lieu de refaire la saisie.

**Dépend de** : T157, T163 ; après T165 s'il est validé (même écran). Normal : des séries ordinaires, écrites en un seul lot. **Périmètre** : `packages/core/src/planification/`, `apps/web/src/ecrans/serie/`.

## Règles

1. « Répéter » dans le formulaire : un nombre de séries (2 à 20) et un écart en jours (1 à 90 ; 15 proposés). Les dates suivent la date décidée. Exemple : plantation le 1er mars, 4 fois, 15 jours → 1er, 16 et 31 mars, 15 avril.
2. **Aperçu avant de créer** : une ligne par série, avec ses dates, ses planches et sa récolte. Chaque ligne se corrige ou se retire.
3. **Places** : chaque série prend les premières planches libres à ses dates, en comptant celles que prennent les séries précédentes du lot. Pas assez de place : dit série par série, « Planter quand même » reste possible.
4. Le bouton dit ce qu'il fait : « Planifier 4 séries ».
5. **Une seule écriture, une seule annulation** pour le lot : toutes ou aucune. Ensuite, chaque série vit seule.
6. **Avertir quand l'écart ne donne pas des récoltes régulières** n'est pas dans ce ticket : l'appli ne connaît pas encore le ralentissement de la pousse. Le dire dans l'aide.

## Critères d'acceptation

- [ ] Tests rouges d'abord : exemple de la règle 1 ; passage d'année ; deux séries du lot sur la même planche ; lot trop grand pour un envoi (`ECRITURES_MAX_PAR_LOT`) refusé avec la raison.
- [ ] Hors ligne : créer, annuler. Rien ne reste après annulation.
- [ ] Dans Planches et la 3D, les séries se voient tout de suite.
