# T125 — Retirer un membre et changer son rôle — critique

## Objectif

Depuis T124, le gérant donne accès à la ferme par un lien, mais ne peut pas reprendre cet accès : seul un `UPDATE` à la main dans la base le fait. Le gérant doit pouvoir retirer un salarié qui part, ou changer son rôle, depuis « Accès à la ferme ».

## Dépend de

T124.

## Ce qui existe déjà (lu le 2026-12-23)

- **Rien n'écrit un retrait ni un rôle.** `membre` n'est pas une table que le téléphone écrit (`table_interdite`, `apps/api/src/sync/upload.ts`). `apps/api/src/sync/equipe.ts` écrit `personne` et `attribution` : « Retirer » dans « Équipe » retire un prénom, **pas un accès**. `structure.ts` ne fait que lire les droits.
- **Les lectures suivent déjà le retrait** : `roleDansLaFerme` et `fermesDeLUtilisateur` sont relus à chaque requête de l'API ; les règles PowerSync (`fermes_actives`) retirent du téléphone les lignes de la ferme quittée, refus compris (T10u, Q25), et la ferme active change seule (`ferme-active.ts`).
- **Un trou dans les envois** : `POST /sync/upload` lit les fermes de l'utilisateur **avant** la transaction du lot. Un envoi commencé juste avant le retrait peut s'écrire juste après.
- **Un message perdu** : une création dans une ferme quittée est refusée par `ferme_interdite`, refus rangé sans ferme, donc visible. Une **modification** (PATCH) y est refusée par « introuvable », ce qui n'explique rien.
- **Les liens** : l'acceptation refuse déjà un lien créé avant le retrait de la cible, ou par un gérant qui ne l'est plus (T124). Ces liens restent pourtant affichés « en attente ».

## Périmètre

- `apps/api/src/auth/liens.ts`, `apps/api/src/auth/routes.ts` (mot de passe), `apps/api/src/fermes.ts`, `apps/api/src/sync/upload.ts`, `apps/api/src/sync/messages.ts`.
- `apps/web/src/ecrans/ferme/acces/`, `apps/web/src/ecrans/ferme/compte/` (nouveau), `apps/web/src/ecrans/ferme/EcranFerme.tsx`, `apps/web/src/ecrans/ferme/Refus.tsx`, `apps/web/src/ecrans/creer-ferme/`, `apps/web/src/App.tsx`.
- `docs/modele-donnees.md`, `docs/mise-en-ligne.md`.
- `packages/db` : **une migration est nécessaire** pour enregistrer le créateur de la ferme (la base ne le garde pas, et la transmission ne se déduit pas des adhésions). `membre.role` et `membre.supprime_le` existent.

## Règles

1. **Gérant seul.** Dans « Qui a accès », le gérant retire un membre ou change son rôle (équipier, gérant), avec une confirmation en un tap qui dit ce qui va se passer. Équipier : 403. Autre ferme, membre inconnu, retiré ou seulement invité : 404. En ligne seulement ; hors ligne, l'écran dit qu'il faut du réseau.
2. **Toujours au moins un gérant actif.** Retirer ou rétrograder le dernier gérant est refusé (409 `dernier_gerant`), soi-même compris. Vrai aussi pour des demandes simultanées : deux gérants qui se retirent l'un l'autre, ou se rétrogradent chacun, une seule réussit. Un gérant dont le compte est supprimé ne compte pas.
3. **L'accès cesse tout de suite côté serveur.** Toute requête après la réponse du retrait est refusée, même avec un jeton d'accès encore valable. Le droit est relu **dans** la transaction de chaque lot d'envoi, et exclu avec le retrait par un verrou : un envoi en cours finit avant le retrait, ou est refusé en entier. Même règle pour un gérant rétrogradé et les écritures réservées au gérant.
4. **À la synchro suivante, le téléphone efface** les données de cette ferme, et elles seules. Ses autres fermes, son compte et ses sessions ne bougent pas. S'il n'a plus de ferme, l'écran dit « Vous n'avez plus accès à cette ferme », pas seulement « Créer ma ferme ».
5. **L'historique reste, à son nom.** Rien de ce qu'il a saisi n'est effacé ni réattribué ; sa ligne `membre` reste (`supprime_le`). Sa `personne` dans l'équipe et ses travaux attribués restent aussi : le gérant les retire à part, et l'écran le lui dit.
6. **Ses liens en attente sont révoqués** dans la même transaction : ceux qui visent son adresse pour cette ferme, et ceux qu'il a créés s'il était gérant. Un gérant rétrogradé : ceux qu'il a créés. Les liens des autres fermes ne bougent pas.
7. **Ses saisies non envoyées sont refusées avec un message clair**, visible sur son téléphone après l'effacement de la ferme, création comme modification : « Vous ne faites plus partie de cette ferme : saisie non enregistrée. » Le message ne contient ni le nom de la ferme ni une donnée de la ferme (Q25). Sa file n'est jamais bloquée.
8. **Lien « gérant » accepté par un équipier** : le rôle ne change pas (T124). L'écran du gérant le montre et propose « Passer gérant ». `/liens/accepter` ne change pas.
9. **Répéter est sans risque** : retirer un membre déjà retiré, ou redonner le même rôle, ne change rien et ne révoque rien de plus. Un membre retiré revient par un lien neuf (T124).

Verrous : le verrou de la ferme (`ferme:<id>`) d'abord, puis les comptes, puis les adhésions. Chaque lot d'envoi prend son compte (`FOR KEY SHARE`) avant de relire ses adhésions (`FOR SHARE`). `/liens/accepter` ne prend pas le verrou de la ferme.

Précisions : un DELETE d'un membre déjà retiré répond 204 (la règle 9 l'emporte sur le 404 de la règle 1). Qui n'a jamais été membre garde la réponse actuelle. Redevenu membre avant d'envoyer, ses saisies en attente sont acceptées avec les droits de son nouveau rôle.

Contrat détaillé : `apps/api/src/auth/test/contrat-membres.ts`.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord, au moins un par règle, avec attaque : équipier, gérant d'une ferme voisine, dernier gérant, retraits croisés simultanés, envoi en vol pendant le retrait, jeton d'accès encore valable.
- [ ] Test contre le vrai PowerSync : membre de deux fermes, retiré de l'une ; ses données disparaissent du téléphone, l'autre ferme reste entière, une saisie faite hors ligne avant la synchro est refusée avec le message de la règle 7.
- [ ] Test e2e à deux navigateurs : le gérant retire, le salarié perd la ferme ; le gérant change un rôle, l'écran du salarié suit.
- [ ] Un téléphone pas encore mis à jour perd l'accès de la même façon.
- [ ] Captures au format iPhone dans `docs/suivi/` ; démarrage sous le budget sans le relever.
- [ ] `pnpm verif` passe.

## Limites connues, à écrire dans `docs/modele-donnees.md`

- Un téléphone hors ligne garde les données de la ferme jusqu'à sa prochaine synchro : on ne peut pas effacer un téléphone éteint.
- Un export déjà fait reste chez celui qui l'a fait.

## Hors périmètre

Un équipier qui quitte lui-même une ferme, supprimer une ferme ou un compte, transmettre le statut de créateur sans se retirer ni se rétrograder.

## Décisions du chef (2026-12-23)

1. **Le créateur de la ferme** ne peut être ni retiré ni rétrogradé par un autre gérant ; lui seul peut se retirer. La base ne le garde pas : tant que rien n'est enregistré, c'est l'auteur de la plus ancienne adhésion de gérant (date de création, puis identifiant), supprimées comprises. Il est enregistré avant tout changement de rôle. Un gérant peut retirer ou rétrograder un autre gérant non créateur.
2. **Se retirer ou se rétrograder soi-même** est permis s'il reste un autre gérant actif, avec une confirmation plus nette. Le créateur qui part transmet ce statut au gérant qu'il choisit.
3. **Lien « gérant » accepté par un équipier** : le rôle ne change pas ; le gérant voit le rôle actuel et « Passer gérant ».
4. **Changer son propre mot de passe**, ajouté à ce ticket (tous les rôles) : mot de passe actuel exigé, autres sessions fermées, mêmes limites d'essais que la connexion. Il révoque aussi les liens de remise à zéro en attente pour son adresse.
