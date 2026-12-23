# T124b — Une reconnexion tardive ne rouvre jamais un compte — critique

## Objectif

Suites de la contre-relecture de T124. Sur un téléphone partagé, une réponse du serveur arrivée trop tard ne doit ni rouvrir un compte déconnecté, ni en remplacer un autre, ni écraser une session neuve par une session fermée.

## Dépend de

T124.

## Périmètre

- `apps/web/src/connexion/`, `apps/web/src/donnees/jeton.ts`, `apps/web/src/ecrans/accueil/`, `apps/web/src/ecrans/ferme/EcranFerme.tsx`.
- `apps/api/src/sync/upload.ts`, `apps/api/src/fermes.ts`.

## Règles

1. **Se reconnecter, accepter un lien, se connecter** : la session reçue n'est rangée que si l'écran est encore là et si la session du téléphone n'a, depuis l'envoi, ni disparu ni changé de compte. Sans réponse au bout de 20 s, la demande est abandonnée et l'écran le dit.
2. **Renouvellement** : les jetons reçus ne sont rangés que si le jeton rangé est encore celui envoyé. Sinon la session rangée fait foi.
3. **Interblocage** : un envoi de la synchro et `POST /fermes/:id/membres` prennent le compte (`FOR KEY SHARE`) avant tout autre verrou, comme l'acceptation d'un lien.
4. **Déconnexion** : c'est la session rangée, relue au moment de révoquer, qui est révoquée, si elle est du même compte ; celle d'un autre compte n'est ni révoquée ni effacée.
5. **« Se reconnecter »** reste accessible quand un sous-écran de « Ferme » couvre la carte, sans perdre la saisie en cours dans ce sous-écran.

## Critères d'acceptation

- [ ] Tests rouges d'abord, au moins un par règle.
- [ ] Démarrage sous le budget sans le relever.
- [ ] `pnpm verif` passe.

## Hors périmètre

Retirer un membre (T125), changer son propre mot de passe.
