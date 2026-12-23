# T124 — Un salarié rejoint la ferme par un lien, mot de passe remis à zéro par le propriétaire — critique

## Objectif

Depuis T94, un salarié invité ne peut pas rejoindre la ferme : l'invitation passait par un code par mail. Proposition de Q60 (a, b), retenue le 2026-12-22 (« prends les décisions les plus logiques »).

## Dépend de

T94.

## Périmètre

- `packages/db/migrations/`, `packages/db/src/schema.ts`, `apps/api/src/auth/`, `apps/api/src/fermes.ts`.
- `apps/web/src/ecrans/ferme/`, écran de connexion.
- `docs/modele-donnees.md`, `docs/mise-en-ligne.md`.

## Règles

1. **Lien d'invitation** créé par le gérant dans « Ferme » pour une adresse et un rôle précis, à envoyer soi-même (partage du téléphone). Usage unique, 7 jours, révocable.
2. **Seule l'empreinte du jeton est gardée** en base. Le jeton est dans le fragment de l'adresse (`#…`) : il n'atteint ni le serveur web ni ses journaux.
3. Le salarié ouvre le lien, voit la ferme et l'adresse concernée, choisit son mot de passe et entre. Adresse qui a déjà un compte : il doit se connecter avec son mot de passe actuel ; **un lien d'invitation ne change jamais le mot de passe d'un compte existant**.
4. Accepter est atomique : deux ouvertures simultanées, une seule réussit.
5. **Remise à zéro** : le propriétaire crée, pour un membre de sa ferme, un lien de même nature (24 h). Refusé pour lui-même, pour un autre propriétaire et pour un compte membre d'une autre ferme : sinon un propriétaire prendrait la main sur les données d'une ferme voisine. Utiliser le lien ferme toutes les sessions du compte.
6. Mêmes limites d'essais que la connexion ; réponses identiques pour un lien faux, expiré, utilisé ou révoqué ; aucun jeton dans un journal.
7. Hors ligne, créer ou accepter un lien dit clairement qu'il faut du réseau.

## Critères d'acceptation

- [ ] Tests rouges du testeur d'abord, une par règle, avec attaque : lien d'une autre ferme, rôle modifié, réutilisation, compte existant, concurrence, propriétaire d'une ferme voisine.
- [ ] Test e2e : inviter, accepter dans un second navigateur, voir la ferme.
- [ ] `pnpm verif` passe.

## Hors périmètre

L'oubli du mot de passe par le propriétaire, l'envoi de mails.
