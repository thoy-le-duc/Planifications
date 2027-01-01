# T193 — Dicter la journée de l'équipe

**Demande de Théophane (1er janvier 2027)**, dictée telle quelle : « Donc demain matin, il faut que les ouvriers taillent les tomates en F1, F2, F3. Demain, ça sera F3, F4, F5, F6. Il faut commencer par ramasser tomates, ensuite aubergines, courgettes, ensuite travail annexe, arracher les mauvaises herbes autour de la serre. […] Avant, il faut préparer le sol, bien sûr. »
Puis : « s'ils n'ont pas terminé, ils continuent demain ».

**Constat.** Le gérant attribue au doigt des travaux **calculés par l'appli** (T60). Un travail qu'elle n'a pas calculé (« désherber autour de la serre », « tailler F1 ») n'a pas de place, et rien ne se dicte. La base actuelle ne sait pas garder ces consignes : une migration est probable.

**Dépend de** : T183c, T60. **Critique** : synchro et droits (seul le gérant donne des consignes). **Périmètre** : `packages/core/src/dictee/`, `packages/core/src/equipe/`, `apps/web/src/ecrans/dicter/`, `apps/web/src/ecrans/aujourdhui/`, et `packages/db/`, `apps/api/src/sync/` s'il faut une migration.

## Règles

1. Une phrase donne une liste **dans l'ordre dit** : travail, culture, planches, jour. Le gérant relit, corrige, valide en un tap. Rien ne part avant.
2. Une consigne n'est **jamais un travail fait** : « ramasser les tomates » n'écrit aucune récolte.
3. Pas fini le soir : la consigne reste le lendemain, avec les planches déjà faites cochées.
4. Un travail déjà calculé par l'appli est attribué, pas créé en double. Un travail libre a un nom court et un lieu, même sans culture.
5. « Les ouvriers » : toute l'équipe ; un prénom : cette personne.
6. Un lieu ou un mot pas compris se demande.

## Critères d'acceptation

- [ ] Tests rouges d'abord, avec la phrase ci-dessus mot pour mot.
- [ ] Un équipier ne peut pas créer de consigne (serveur) ; une autre ferme ne voit rien.
- [ ] Hors ligne, au téléphone ; annulable.
