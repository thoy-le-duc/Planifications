# T94 — Connexion par adresse et mot de passe, sans mail — **critique** (sécurité, base)

## Objectif

Théophane n'a jamais reçu le code de connexion : le mail ne part pas (aucun envoi « Votre code de connexion » dans Brevo depuis septembre), et régler l'envoi de mails le bloque depuis des semaines. Décision de Théophane (2026-12-12) : pour un outil utilisé par sa ferme, on se connecte avec **son adresse et un mot de passe**, sans aucun mail. Son compte actuel garde tout (« ok garde tout »). Le jour d'une commercialisation, on remettra un circuit par mail propre.

## Dépend de

T09, T09b, T09c (fait).

## Périmètre

- `packages/db/src/schema.ts`, `packages/db/migrations/` (nouvelle migration), `packages/db/src/securite.ts` (nouvelle action limitée)
- `apps/api/src/auth/` (nouvelle route, hachage du mot de passe), `apps/api/src/config.ts`, `apps/api/src/demarrage.ts`, `apps/api/src/index.ts` si besoin
- `apps/web/src/connexion/` (écran et client)
- Tests correspondants, `docs/mise-en-ligne.md` (tableau des variables : SMTP devient facultatif), `docs/backlog/README.md`, `docs/journal.md`

## Règles métier

1. **Table** `securite.mot_de_passe` (`utilisateur_id` clé primaire vers `utilisateur`, `hache` texte non nul, `cree_le`, `modifie_le`), jamais publiée ; décision du chef : empreinte hors de la table publiée `utilisateur` (qui n'a aucune colonne de mot de passe, Q9). Pas de ligne = compte sans mot de passe. Hachage **scrypt** de `node:crypto` (aucune dépendance ajoutée), paramètres **N=2^15, r=8, p=3** pour les nouvelles empreintes (une empreinte ancienne, ex. N=2^14 p=1, reste vérifiable : paramètres relus dans la chaîne), sel aléatoire de 16 octets par mot de passe, paramètres écrits dans la chaîne stockée (`scrypt$N$r$p$sel$empreinte`, base64), comparaison en temps constant (`timingSafeEqual`). Jamais de mot de passe ni d'empreinte dans un journal, une réponse ou la synchro : les règles PowerSync gardent leur liste de colonnes explicite pour `utilisateur` (test qui le vérifie).
2. **Mot de passe accepté** : 10 caractères au moins, 200 au plus (forme NFC). Sinon 400 `mot_de_passe_trop_court` / `mot_de_passe_trop_long`.
3. **`POST /auth/mot-de-passe`** `{ email, motDePasse }` → même réponse que `/auth/verifier` en cas de succès (`utilisateurId`, `jetonAcces`, `jetonRenouvellement` ; même famille de jetons, mais **aucune invitation en attente n'est acceptée** — voir règle 7). Trois cas :
   - **compte avec mot de passe** : connexion si le mot de passe correspond, sinon 401 `identifiants_invalides` ;
   - **adresse inconnue** : le compte est **créé** avec ce mot de passe, puis connecté (inscription directe) ;
   - **compte existant sans mot de passe** : voir règle 5.
   Compte supprimé : 401 `identifiants_invalides`. Adresse piégée ou invalide : comme `/auth/verifier` (400).
4. **Force brute** : limite par IP (nouvelle action de `limite-ip.ts`, 60 essais par heure et par IP, 429 + `retry-after`), et par adresse : **10 échecs en 24 h bloquent l'adresse 24 h** (429 + `retry-after`), même avec le bon mot de passe, sans révéler si le compte existe. Les échecs se comptent en base (table ou colonnes au choix du testeur, sérialisés par un verrou de l'adresse comme `/auth/code`). Un succès remet le compteur à zéro.
5. **Premier mot de passe d'un compte existant** (le compte de Théophane, créé par code avant T94) : un compte non supprimé sans mot de passe peut **choisir** son mot de passe à sa première connexion par `/auth/mot-de-passe`, **jusqu'au 2027-01-31 23:59:59 UTC inclus** (constante `FIN_PREMIER_MOT_DE_PASSE`, horloge injectée `ctx.maintenant()`). Après cette date : 401 `identifiants_invalides`. Une fois le mot de passe posé, la règle 3 s'applique (il ne se change plus par cette route). Risque accepté par écrit dans la PR : pendant la fenêtre, quelqu'un qui connaîtrait l'adresse d'un compte existant et l'adresse de l'appli pourrait choisir le mot de passe avant son titulaire ; aujourd'hui seul le compte de Théophane est concerné et il le fait dès la mise en ligne.
6. **L'API démarre sans SMTP** : `SMTP_HOTE` devient facultatif. Sans relais, `POST /auth/code` répond **503** `courriel_indisponible` (sans écrire de code en base) ; avec relais, rien ne change. `COURRIEL_CONSOLE` garde ses règles.
7. **Invitations** (décision du chef, relecture critique) : `/auth/mot-de-passe` n'accepte **aucune** invitation en attente, dans aucun cas (inscription directe, premier mot de passe, compte qui avait déjà un mot de passe) : l'invitation reste « invite ». Sinon : invitation, un tiers pose le premier mot de passe, se reconnecte, et l'invitation serait acceptée. `/auth/verifier` (code par mail) garde son comportement. L'arrivée des salariés par mot de passe fera l'objet d'un ticket suivant.
8. **Écran de connexion** : une seule étape, « Adresse e-mail » + « Mot de passe » (champ masqué, bouton « Afficher »), bouton « Se connecter ». Sous le bouton : « Première fois ? Tapez votre adresse et choisissez un mot de passe (10 caractères au moins). » Messages en français, sans jargon : identifiants refusés, trop d'essais (« Réessayez dans N min »), hors ligne, mot de passe trop court. Le parcours par code disparaît de l'écran (la route `/auth/code` reste côté API). La session obtenue est stockée exactement comme aujourd'hui (`sessionValide`), et tout le reste de l'appli (renouvellement, déconnexion, hors ligne) est inchangé.

## Critères d'acceptation

- [ ] Migration et table `securite.mot_de_passe` (décision du chef : empreinte hors de la table publiée `utilisateur`) ; empreinte scrypt vérifiée (sel distinct pour deux mêmes mots de passe, comparaison en temps constant).
- [ ] Les trois cas de la règle 3, la fenêtre de la règle 5 (avant, pile à la borne, après), le compte supprimé.
- [ ] Limites de la règle 4 (IP et adresse, compteur remis à zéro par un succès, réponse identique compte existant ou non), y compris en parallèle.
- [ ] Aucune empreinte dans les règles PowerSync, les réponses ni les journaux.
- [ ] L'API démarre sans `SMTP_HOTE` ; `/auth/code` répond 503 sans relais.
- [ ] Règle 7 : inscription directe sans acceptation d'invitation.
- [ ] Écran : connexion et première fois, messages d'erreur, session stockée comme avant (tests de l'écran).
- [ ] `docs/mise-en-ligne.md` : SMTP marqué facultatif ; première connexion par mot de passe expliquée en trois lignes.
- [ ] `pnpm verif` passe en entier.

## Hors périmètre

- Mot de passe oublié, changement de mot de passe depuis l'appli, salariés invités par mot de passe (ticket suivant).
- Retirer le code par mail de l'API.
