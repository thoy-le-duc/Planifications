# Mettre l'appli en ligne, pas à pas

Ce guide est pour Théophane. Il ne demande aucune connaissance de programmation : on clique, on copie, on colle. Prévoir **une heure**, un ordinateur (pas un téléphone) et la boîte mail de la ferme.

Le résultat : l'appli sur une adresse du type `https://appli-ferme.vercel.app`, avec ta vraie ferme, ton compte, et la synchro entre appareils. Tout est **gratuit** pendant la phase de développement (limites en fin de guide).

## Avant de commencer

- Ne donne **jamais** un mot de passe, une clé ou une adresse de base de données à Claude, dans un ticket, un message ou un fichier du dépôt. Tu les copies d'un site à un autre, et c'est tout.
- Le dépôt GitHub est **public jusqu'au 1er novembre** : tout ce qui y est écrit est lisible par n'importe qui. Raison de plus pour ne rien y mettre.
- Ne commence que lorsque Claude t'a dit que ce guide et la mise en place de Vercel (tickets T38a et T38b) sont **fusionnés dans `main`** : avant, le dépôt n'a pas encore le fichier `vercel.json` et l'étape 5 échouera.
- Garde un **gestionnaire de mots de passe** (ou, à défaut, un carnet papier) ouvert : plusieurs valeurs seront à recopier plus tard.
- Ordre à suivre : Neon, migrations, secret GitHub des migrations automatiques, PowerSync, secrets GitHub des règles de synchro automatiques, Brevo, Vercel, retour sur PowerSync, premier compte.

### Ce que tu vas manipuler

| Service | À quoi il sert | Où |
| --- | --- | --- |
| Neon | la base de données (tes cultures, ta ferme) | Francfort (UE) |
| PowerSync Cloud | la synchro entre téléphone et base | UE |
| Brevo | l'envoi du code à 6 chiffres par courriel | UE |
| Vercel | l'appli et l'API (Paris) | Paris |
| GitHub Codespaces | un petit terminal dans le navigateur, une seule fois, pour préparer la base | navigateur |
| GitHub Actions | applique seul les nouvelles migrations (étape 2 bis), puis déploie les règles de synchro (étape 3 bis), après chaque mise à jour ; copie la base chaque nuit (étape 10) | serveurs de GitHub |
| Scaleway (ou un autre stockage S3 en UE) | garde les sauvegardes chiffrées, loin de Neon (étape 10) | Paris |

### Les variables, en un coup d'œil

Chaque variable est détaillée à l'étape où tu la poses. Ce tableau est la liste complète de ce que l'appli lit (un test du dépôt vérifie qu'elle est à jour).

| Variable | Quand | D'où vient la valeur |
| --- | --- | --- |
| `DATABASE_URL` | à poser (Vercel) | Neon, adresse « pooled » (étape 1) |
| `JWT_CLES_PRIVEES` | à poser (Vercel) | générée dans Codespaces (étape 2) |
| `JWT_EMETTEUR` | à poser (Vercel) | `https://<ton-adresse-vercel>/api` (étape 5) |
| `JWT_AUDIENCE` | à poser (Vercel) | `powersync-planif`, la même chose que dans PowerSync (étapes 3 et 5) |
| `SMTP_HOTE` | facultatif (Vercel) | rien : sans lui, aucun courriel, on se connecte par mot de passe ; plus tard `smtp-relay.brevo.com` (étape 4) |
| `SMTP_EXPEDITEUR` | facultative, avec `SMTP_HOTE` | l'adresse d'envoi vérifiée chez Brevo (étape 4) |
| `SMTP_UTILISATEUR` | facultative, avec `SMTP_HOTE` | l'identifiant SMTP de Brevo (étape 4) |
| `SMTP_MOT_DE_PASSE` | facultative, avec `SMTP_HOTE` | la clé SMTP de Brevo (étape 4) |
| `PROXY_DE_CONFIANCE` | à poser (Vercel) | `1`, toujours (étape 5) |
| `SMTP_PORT` | facultative | rien : 587 par défaut, c'est le bon |
| `SMTP_SECURITE` | facultative | rien : `starttls` par défaut, c'est le bon |
| `CORS_ORIGINES` | facultative | rien : appli et API sont sur la même adresse |
| `DEEPSEEK_API_KEY` | facultative (Vercel) | la clé de l'assistant de dictée (étape 11) ; sans elle, l'onglet Dicter le dit et tout le reste marche |
| `DEEPSEEK_URL` | facultative | rien : `https://api.deepseek.com` par défaut |
| `DEEPSEEK_MODELE` | facultative | rien : `deepseek-flash` par défaut ; à poser seulement si DeepSeek retire ce nom |
| `VITE_API_URL` | construction (Vercel) | **vide** ou absente : l'appli appelle `/api` sur sa propre adresse (étape 5) |
| `VITE_POWERSYNC_URL` | construction (Vercel) | l'adresse de ton instance PowerSync (étapes 3 et 5) |
| `PORT` | ne pas poser | sert en local seulement, Vercel l'ignore |
| `COURRIEL_CONSOLE` | ne pas poser | sert en développement seulement : l'API refuse de démarrer avec |
| `VERCEL` | posée par Vercel | rien à faire |
| `NODE_ENV` | posée par Vercel | rien à faire |

---

## Étape 1 — Neon : la base de données

1. Ouvre https://neon.com et clique sur **Sign up**.
2. Connecte-toi avec ton compte GitHub (le plus simple) ou avec ton adresse mail.
3. Ce que tu dois voir : un écran « Create project » ou ton tableau de bord Neon vide.
4. Clique sur **Create project** (ou **New project**).
5. Nom du projet : `planifications`.
6. Région : choisis **Europe (Frankfurt)**, `aws-eu-central-1`. Ne prends pas une région américaine : tes données doivent rester en UE.
7. Version de Postgres : garde celle proposée par défaut (16 ou plus récente).
8. Clique sur **Create**.
9. Ce que tu dois voir : le tableau de bord du projet, avec un bouton **Connect**.

### Activer la réplication (nécessaire à la synchro)

10. Dans le projet, ouvre **Settings** (Paramètres), puis **Logical Replication**.
11. Clique sur **Enable**, puis confirme.
12. Ce que tu dois voir : un message disant que la réplication logique est activée. C'est définitif et sans danger pour ton projet : la base redémarre une fois, en quelques secondes.

### Copier les deux adresses de la base

13. Clique sur **Connect** en haut du tableau de bord.
14. Dans la fenêtre : rôle `neondb_owner`, base `neondb`. Ne change rien.
15. Vérifie que l'interrupteur **Connection pooling** est activé (il l'est en général par défaut) : l'adresse affichée contient maintenant `-pooler` dans son nom d'hôte. C'est l'adresse **pooled**.
16. Affiche la valeur (icône œil) puis copie-la avec le bouton de copie, et colle-la dans ton gestionnaire de mots de passe sous le nom `Neon pooled`. Elle ressemble à `postgresql://neondb_owner:…@ep-xxxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`.
17. Désactive l'interrupteur **Connection pooling** : l'adresse perd le `-pooler`. C'est l'adresse **directe**.
18. Copie-la et enregistre-la sous le nom `Neon directe`.
19. Pourquoi deux adresses : l'appli en ligne utilise la **pooled** (elle supporte beaucoup de petites connexions). Les migrations et la synchro ont besoin de la **directe**.

Ces adresses contiennent ton mot de passe de base. Elles ne vont que dans ton gestionnaire, dans le terminal de l'étape 2, dans le secret de l'environnement GitHub `production` (étape 2 bis), dans Vercel et dans PowerSync.

---

## Étape 2 — Migrations : créer les tables

Les « migrations » créent les tables vides de ta ferme dans Neon. On les lance ici **une seule fois**, à la première mise en ligne. Ensuite c'est **automatique** : après chaque mise à jour fusionnée dans `main`, GitHub applique lui-même les nouvelles migrations (étape 2 bis). Le terminal ne sert plus qu'**en secours**.

**La voie que nous choisissons : GitHub Codespaces.** C'est un petit ordinateur prêté par GitHub, dans ton navigateur, qui a déjà tout ce qu'il faut. Rien à installer sur ton ordinateur, et on le supprime après. Le terminal reste chez toi : l'adresse de la base ne passe par aucune conversation et n'est écrite dans aucun fichier du dépôt.

*Pourquoi pas depuis ton ordinateur ?* Cela marche aussi, mais il faut y installer Node 22 et pnpm. Pour un non-développeur, Codespaces est plus court. Pourquoi pas la console Vercel ? Elle n'offre pas de terminal.

### Ouvrir le terminal

1. Ouvre le dépôt sur GitHub : https://github.com/thoy-le-duc/Planifications
2. Clique sur le bouton vert **Code**, onglet **Codespaces**, puis **Create codespace on main**.
3. Ce que tu dois voir : au bout d'une à deux minutes, un éditeur de code dans le navigateur, avec une zone **Terminal** en bas. Si elle est cachée : menu **Terminal**, puis **New Terminal**.
4. Dans le terminal, écris `pnpm install` puis Entrée. Si le message est « pnpm : commande introuvable », écris d'abord `corepack enable` puis Entrée, et recommence `pnpm install`.
5. Ce que tu dois voir : une série de lignes, puis `Done in …`. Avant de continuer, écris `node -v` puis Entrée. Il doit afficher `v22.18` ou plus (v22.20, v24…). Si c'est plus ancien (v20…) : écris `nvm install 22 && nvm use 22`, puis refais `pnpm install`.

### Coller l'adresse sans la laisser traîner

6. Dans le terminal, écris cette ligne (elle ne contient pas ton secret) puis Entrée :

   ```
   read -rs -p "Adresse de la base : " DATABASE_URL && export DATABASE_URL
   ```

7. Ce que tu dois voir : `Adresse de la base :` et un curseur.
8. Colle l'adresse **directe** (`Neon directe`, sans `-pooler`), avec Ctrl+V (ou Cmd+V sur Mac). **Rien ne s'affiche, c'est normal** : la saisie est cachée. Appuie sur Entrée.

### Lancer les migrations

9. Écris cette ligne puis Entrée :

   ```
   pnpm --filter @planif/db migrer
   ```

10. Ce que tu dois voir : quelques secondes d'attente, puis la phrase **`Migrations appliquées.`**
11. Si tu vois `DATABASE_URL absente`, refais les points 6 à 8. Si tu vois une erreur de connexion, vérifie que tu as bien collé l'adresse entière.
12. Vérification facultative : dans Neon, menu **Tables** : une trentaine de tables sont apparues (`ferme`, `zone`, `membre`…).

### Générer la clé qui signe les connexions

13. Dans le même terminal, écris puis Entrée :

    ```
    pnpm --filter @planif/api cles
    ```

14. Ce que tu dois voir : **une seule longue ligne** qui commence par `{"keys":[{` et finit par `}]}`.
15. Sélectionne toute cette ligne à la souris, copie-la et colle-la dans ton gestionnaire sous le nom `JWT_CLES_PRIVEES`. C'est un secret : ne la montre à personne.

### Créer l'utilisateur de synchro dans Neon

PowerSync lit la base avec un compte à part, qui ne peut rien écrire. Cette partie se fait dans Neon, pas dans le terminal.

16. Dans Neon, menu **SQL Editor**.
17. Invente un mot de passe long (20 caractères ou plus, lettres et chiffres, sans apostrophe) et enregistre-le dans ton gestionnaire sous `Mot de passe powersync_role`.
18. Colle ceci dans l'éditeur, en remplaçant `MOT_DE_PASSE_ICI` par ce mot de passe (garde les apostrophes autour) :

    ```sql
    CREATE ROLE powersync_role WITH REPLICATION LOGIN PASSWORD 'MOT_DE_PASSE_ICI';
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO powersync_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO powersync_role;
    REVOKE SELECT ON code_connexion, jeton_renouvellement FROM powersync_role;
    DO $$
    DECLARE f regprocedure;
    BEGIN
      FOR f IN SELECT oid FROM pg_proc WHERE pronamespace = 'pg_catalog'::regnamespace AND proname = 'pg_logical_emit_message' LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO powersync_role', f);
      END LOOP;
    END $$;
    ```

    Les deux premières lignes sont celles de la documentation PowerSync (lecture seule). La troisième retire l'accès aux codes de connexion et aux jetons, que la synchro n'utilise jamais. Le bloc `DO` rend à PowerSync le droit d'écrire ses repères dans le journal de la base (`pg_logical_emit_message`), que les migrations retirent à tout le monde pour que l'agent ne puisse pas s'en servir (étape 9) : **sans lui, la synchro ne marche pas.** Les droits de réplication suffisent pour le reste : la publication `powersync` a déjà été créée par les migrations.

19. Clique sur **Run**.
20. Ce que tu dois voir : un message de réussite, sans ligne rouge. Si `role "powersync_role" already exists` : le rôle existe déjà ; exécute tout sauf la première ligne. Si `GRANT` signale `permission denied` : préviens Claude (sans adresse ni mot de passe), la synchro risque de ne pas marcher.

### Fermer Codespaces

21. Ferme l'onglet. Pour libérer ta réserve gratuite : sur https://github.com/codespaces, clique sur les trois points à côté de ton codespace, puis **Delete**. L'adresse de la base disparaît avec lui.

---

## Étape 2 bis — Poser le secret DATABASE_URL_PRODUCTION : migrations automatiques

Une fois ce secret posé, plus besoin de Codespaces après chaque mise à jour : dès que la CI de `main` est verte, le workflow GitHub **Migrations de production** applique les nouvelles migrations sur Neon. Sans ce secret, il ne fait rien (il reste vert, avec le message « secret DATABASE_URL_PRODUCTION absent »).

Le secret est chiffré par GitHub : personne ne peut le relire, ni toi, ni Claude, ni les visiteurs du dépôt public. On le range dans un **environnement** nommé `production`, réservé à la branche `main` : il n'est donné qu'aux tâches qui tournent sur `main`, dans l'environnement `production`, jamais à une autre branche ni à une PR. (Un secret « de dépôt » ordinaire serait lisible par n'importe quelle branche poussée : c'est pour cela qu'on ne l'utilise pas.)

1. Ouvre https://github.com/thoy-le-duc/Planifications/settings/environments (ou, sur la page du dépôt : onglet **Settings**, menu de gauche **Environments**).
2. Clique sur **New environment**, écris `production`, puis **Configure environment**. Si `production` est déjà dans la liste (créé tout seul par un premier lancement du workflow), clique simplement dessus.
3. Rubrique **Deployment branches and tags** : choisis **Selected branches and tags**, puis **Add deployment branch or tag rule**, écris `main`, et **Add rule**. Ce que tu dois voir : une seule règle, `main`.
4. Facultatif : coche **Required reviewers** et ajoute-toi. Chaque migration attendra alors ton clic **Approve and deploy** dans l'onglet **Actions** (plus sûr, mais moins automatique). Puis **Save protection rules**.
5. Plus bas, rubrique **Environment secrets** : clique sur **Add environment secret**.
6. **Name** : écris exactement `DATABASE_URL_PRODUCTION`.
7. **Value** : colle l'adresse **directe** de Neon (`Neon directe`, celle **sans** `-pooler`), depuis ton gestionnaire.
8. Clique sur **Add secret**. Ce que tu dois voir : `DATABASE_URL_PRODUCTION` dans la liste **Environment secrets**, sans sa valeur.
9. Vérification : onglet **Actions**, à gauche **Migrations de production**, bouton **Run workflow**, branche `main`, puis **Run workflow**. Au bout d'une à deux minutes, la ligne passe au vert ; en l'ouvrant, l'étape « Migrations, ou arrêt propre si le secret est absent » se termine par **`Migrations appliquées.`**

Pour changer l'adresse (nouveau mot de passe Neon) : même page **Environments** → `production`, crayon à côté de `DATABASE_URL_PRODUCTION`, colle la nouvelle, **Update secret**.

---

## Étape 3 — PowerSync Cloud : la synchro

1. Ouvre https://www.powersync.com et clique sur **Sign up** (ou **Dashboard**).
2. Crée ton compte.
3. Ce que tu dois voir : le tableau de bord PowerSync, avec un bouton pour créer un projet.
4. Clique sur **Create project**, nom : `planifications`.
5. PowerSync crée tout seul deux instances, **Development** et **Production**. Prends **Development** pour l'instant (l'offre gratuite en autorise deux). Si PowerSync te propose une région, choisis **Europe** (Irlande ou Francfort) : tes données doivent rester en UE. Si aucune région n'est proposée, note-le et préviens Claude avant d'aller plus loin.
6. Ce que tu dois voir : l'écran de l'instance, avec une vue **Database Connection** dans le menu.

### Connexion à Neon

7. Ouvre **Database Connection** et choisis l'onglet **Postgres**.
8. Remplis les champs à partir de l'adresse **directe** de Neon (`Neon directe`). Elle se lit ainsi : `postgresql://UTILISATEUR:MOT_DE_PASSE@HÔTE/BASE?sslmode=require`.
   - Host : l'hôte (par exemple `ep-xxxx.eu-central-1.aws.neon.tech`), **sans** `-pooler`.
   - Port : `5432`.
   - Database : `neondb`.
   - Username : `powersync_role`.
   - Password : celui de `Mot de passe powersync_role`.
   - SSL Mode : `verify-full`.
9. Clique sur **Test Connection**.
10. Ce que tu dois voir : un message de réussite (ou une coche verte). Si ça échoue : l'adresse utilisée contient encore `-pooler`, ou la réplication n'est pas activée (étape 1, points 10 à 12).
11. Clique sur **Save Connection**. La mise en place peut prendre quelques minutes.

### Règles de synchro

12. Dans le dépôt GitHub, ouvre le fichier `powersync/sync-config.yaml` et clique sur **Raw** ou sur le bouton de copie. Copie **tout** le contenu.
13. Dans PowerSync, ouvre la vue **Sync Streams** (l'éditeur de règles).
14. Efface ce qui s'y trouve et colle le contenu copié.
15. Clique sur **Deploy** (PowerSync vérifie les règles avant de les mettre en service).
16. Ce que tu dois voir : « Valid » ou « Deployed » sans erreur. Si une erreur parle d'une table introuvable : les migrations (étape 2) n'ont pas été lancées sur cette base.

Ce copier-coller ne se fait qu'**une fois**, à la création de l'instance. Ensuite, c'est l'étape 3 bis qui s'en charge à chaque mise à jour : ne modifie plus les règles dans cet éditeur, le prochain déploiement automatique les remplacerait par celles du dépôt.

### Noter l'adresse de l'instance

17. Clique sur **Connect** dans la barre du haut : la fenêtre affiche l'**adresse** de l'instance (Instance URL). Copie-la. Elle ressemble à `https://xxxxxxxx.powersync.journeyapps.com`.
18. Enregistre-la sous `VITE_POWERSYNC_URL`.

### Authentification (à finir à l'étape 6)

19. La vue **Client Auth** (adresse des clés publiques et audience) se remplit une fois l'appli en ligne : on y revient à l'étape 6. Rien à faire ici.

---

## Étape 3 bis — Poser les secrets PowerSync : règles de synchro automatiques

Quand un ticket change les règles de synchro (`powersync/sync-config.yaml`), il faut les redéployer sur PowerSync, sinon les nouvelles données ne descendent sur aucun téléphone, sans aucune erreur visible (c'est arrivé le 20 octobre avec l'équipe et les produits fertilisants). Une fois ces deux secrets posés, plus de copier-coller : après chaque **Migrations de production** réussi, le workflow GitHub **Règles de synchro PowerSync** fait vérifier les règles par PowerSync, puis les déploie. Si PowerSync les refuse, le workflow passe au **rouge** et rien n'est déployé. Sans ces secrets, il ne fait rien (il reste vert, avec le message « secrets POWERSYNC_ADMIN_TOKEN et POWERSYNC_INSTANCE_ID absents »).

Il utilise l'outil officiel de PowerSync, sa CLI (paquet `powersync@0.10.2`, figé dans le dépôt avec toutes ses dépendances, dossier `scripts/powersync-cli` ; voir https://docs.powersync.com/tools/cli et https://github.com/powersync-ja/powersync-cli), avec sa commande `deploy sync-config` : elle ne touche qu'aux règles, jamais à la connexion à Neon ni à l'authentification réglées à l'étape 3. Il lui faut deux secrets et deux variables :

- `POWERSYNC_ADMIN_TOKEN` : un **jeton d'accès personnel** PowerSync (Personal Access Token). Il permet d'administrer ton compte PowerSync, comme un mot de passe.
- `POWERSYNC_INSTANCE_ID` : l'**identifiant de l'instance** dont tu as collé les règles à l'étape 3 (celle de `VITE_POWERSYNC_URL`), 24 caractères, chiffres et lettres de `a` à `f`.
- `POWERSYNC_ORG_ID` et `POWERSYNC_PROJECT_ID` : l'**organisation** et le **projet** de cette instance, 24 caractères chacun. Ce ne sont pas des secrets (ils se lisent dans l'adresse de ton navigateur), donc des **variables** GitHub. Le script les écrit dans un fichier `cli.yaml` (avec l'identifiant de l'instance, jamais le jeton), placé dans une copie temporaire du dossier `powersync/` : c'est le seul endroit où la CLI les lit (pas dans des variables d'environnement). Sans eux, la CLI doit les deviner à partir de l'instance, et au moindre échec elle répond « Instance … was not found or is not accessible with the current token » sans dire pourquoi : c'est ce qui est arrivé au premier essai.

Les deux premiers sont des secrets de GitHub, les deux autres des variables de GitHub, pas des variables de l'appli : aucun ne va dans Vercel ni dans le tableau « Les variables, en un coup d'œil ».

Comme à l'étape 2 bis, tous vont dans l'environnement GitHub `production`, réservé à `main`, jamais « de dépôt ».

### Créer le jeton PowerSync

1. Ouvre https://dashboard.powersync.com/account/access-tokens (ou, dans le tableau de bord PowerSync, les réglages de ton compte, rubrique des jetons d'accès).
2. Crée un jeton. Nom : `github-regles-planifications`. Si PowerSync propose une durée de validité, prends la plus longue et **note la date d'expiration** dans ton gestionnaire : à cette date, le workflow passera au rouge et il faudra recommencer ces points 1 à 3 puis 9.
3. Copie le jeton tout de suite (PowerSync ne le remontre pas) et range-le dans ton gestionnaire sous `Jeton PowerSync GitHub`.

### Relever l'identifiant de l'instance

4. Dans le tableau de bord PowerSync, ouvre ton projet `planifications`, puis l'instance de l'étape 3.
5. Relève son identifiant (Instance ID) : 24 caractères, chiffres et lettres de `a` à `f`, par exemple `0123456789abcdef01234567` (celui-ci est inventé). Ce n'est pas un secret au sens strict, mais on le range avec le jeton. Si tu ne le trouves pas, demande à Claude **sans** lui donner le jeton : il te dira où cliquer.
5 bis. Les trois identifiants se lisent d'un coup dans l'adresse du tableau de bord quand l'instance est ouverte : `https://dashboard.powersync.com/org/<ORG>/project/<PROJET>/<INSTANCE>/`. Le premier bloc de 24 caractères après `/org/` est l'organisation, celui après `/project/` le projet, le suivant l'instance. Relève-les un par un, sans espace.

### Poser les deux secrets dans GitHub

6. Ouvre https://github.com/thoy-le-duc/Planifications/settings/environments et clique sur `production` (créé à l'étape 2 bis ; sinon, refais-en les points 2 et 3 : environnement `production`, règle de branche `main` seule).
7. Rubrique **Environment secrets** : clique sur **Add environment secret**, **Name** : écris exactement `POWERSYNC_ADMIN_TOKEN`, **Value** : colle le jeton, sans espace avant ni après, puis **Add secret**.
8. Encore **Add environment secret** : **Name** `POWERSYNC_INSTANCE_ID`, **Value** : l'identifiant de l'instance, puis **Add secret**. Ce que tu dois voir : `POWERSYNC_ADMIN_TOKEN` et `POWERSYNC_INSTANCE_ID` dans la liste **Environment secrets**, sans leur valeur.
8 bis. Même page, rubrique **Environment variables** : clique sur **Add environment variable**, **Name** : `POWERSYNC_ORG_ID`, **Value** : l'organisation relevée au point 5 bis, puis **Add variable**. Encore **Add environment variable** : **Name** `POWERSYNC_PROJECT_ID`, **Value** : le projet, puis **Add variable**. Ce que tu dois voir : les deux noms dans **Environment variables**, avec leur valeur (c'est normal, elles ne sont pas secrètes). Pose les deux ou aucune : le script refuse d'en avoir un seul.
9. Vérification : onglet **Actions**, vérifie d'abord que le dernier **Migrations de production** est vert (lancer les règles avant les migrations peut viser une table pas encore créée). Puis, à gauche, **Règles de synchro PowerSync**, bouton **Run workflow**, branche `main`, puis **Run workflow**. Au bout d'une à trois minutes, la ligne passe au vert. En l'ouvrant : l'étape « Valider les règles de synchro, ou arrêt propre si les secrets sont absents » se termine par **`Règles de synchro valides.`**, puis l'étape « Déployer les règles de synchro, ou arrêt propre si les secrets sont absents » par **`Règles de synchro déployées.`**

Si l'étape de validation est rouge avec « mal formé » ou « absent », c'est le secret nommé qui est à recoller (crayon à côté du secret, **Update secret**). Le message ne montre jamais sa valeur. Quand la CLI échoue, le script lance lui-même un **diagnostic du jeton** et l'écrit en bas du journal de l'étape rouge, sous « Diagnostic du jeton (powersync fetch instances) » (il ne montre jamais le jeton, seulement des identifiants, qui ne sont pas secrets) :

- **« jeton refusé : recréez-le »** : PowerSync n'a même pas voulu lister les instances. Le jeton est révoqué, expiré, mal copié ou invalide : recrée-le (points 1 à 3) et remplace `POWERSYNC_ADMIN_TOKEN` (point 7).
- **« le jeton ne voit pas cette instance : recréez-le en étant connecté au compte et à l'organisation de l'instance »** : le jeton est valable, mais l'instance attendue n'est pas dans la liste des instances qu'il voit (le script en donne le nombre et les identifiants). Il a été créé sous un autre compte ou une autre organisation. Dans le tableau de bord PowerSync, vérifie en haut que tu es dans l'organisation de l'instance, recrée le jeton (points 1 à 3) et remplace `POWERSYNC_ADMIN_TOKEN`.
- **« instance attendue : visible »** : le jeton n'est pas en cause. Relis les identifiants : `POWERSYNC_INSTANCE_ID` (secret, point 8), `POWERSYNC_ORG_ID` et `POWERSYNC_PROJECT_ID` (variables, points 5 bis et 8 bis), en les comparant à la liste affichée par le diagnostic.

---

## Étape 4 — Brevo : l'envoi du code par courriel (facultatif)

**Ne la fais pas sans prévenir Claude** : une protection manque encore pour les anciennes invitations par code (`docs/modele-donnees.md`, 7 ter).

**Tu peux sauter cette étape.** Depuis décembre 2026, on se connecte avec son adresse et un mot de passe, sans aucun courriel (étape 7). Brevo ne servira que le jour où l'appli enverra de nouveau des messages ; sans `SMTP_HOTE`, l'API démarre normalement.

1. Ouvre https://www.brevo.com et clique sur **Sign up free**.
2. Crée le compte avec l'adresse de la ferme, confirme le courriel reçu, remplis le profil demandé (adresse de la ferme, activité).
3. Ce que tu dois voir : le tableau de bord Brevo.

### Vérifier l'adresse qui enverra les codes

4. Menu en haut à droite (ton nom), **Senders, Domains & Dedicated IPs**, onglet **Senders**.
5. Clique sur **Add a sender**.
6. Nom : `Planifications`. Adresse : une adresse de la ferme que tu peux lire (par exemple `contact@tonnomdedomaine.fr`).
7. Brevo envoie un code de vérification à cette adresse. Ouvre ce courriel et saisis le code dans Brevo.
8. Ce que tu dois voir : l'adresse dans la liste, marquée **Verified** (ou « Active »).
9. Enregistre-la sous `SMTP_EXPEDITEUR`.
10. Bon à savoir : avec une adresse gratuite (Gmail…), les codes peuvent atterrir dans les indésirables. Avec une adresse de ton propre nom de domaine, il vaut mieux valider le **domaine** (onglet **Domains**, Brevo indique les lignes à ajouter chez ton hébergeur de domaine). Pour un premier essai, l'adresse suffit.

### Créer la clé SMTP

11. Menu à droite, **SMTP & API**, onglet **SMTP**.
12. Ce que tu dois voir : un serveur `smtp-relay.brevo.com`, un port `587`, et un **identifiant** (une adresse du type `abc123@smtp-brevo.com`).
13. Enregistre l'identifiant sous `SMTP_UTILISATEUR`.
14. Clique sur **Generate a new SMTP key**, nom : `planifications`.
15. Brevo affiche la clé **une seule fois**. Copie-la tout de suite et enregistre-la sous `SMTP_MOT_DE_PASSE`.
16. Si Brevo demande d'activer l'envoi par SMTP (compte neuf), suis le bouton qu'il propose ou écris à son support : cela peut prendre un jour ouvré.

---

## Étape 5 — Vercel : l'appli et l'API

1. Ouvre https://vercel.com et clique sur **Sign Up**, puis **Continue with GitHub**.
2. Autorise Vercel à lire ton dépôt `planifications` (l'accès à ce seul dépôt suffit).
3. Ce que tu dois voir : ton tableau de bord Vercel. Tu y as peut-être déjà un projet pour la démo : **ne le touche pas**.
4. Clique sur **Add New…** puis **Project**.
5. Dans la liste de tes dépôts GitHub, cherche `planifications` et clique sur **Import**.
6. **Project Name** : `appli` (si le nom est déjà pris, mets `appli-ferme`).
7. **Framework Preset** : `Other`.
8. **Root Directory** : laisse `./` (la **racine du dépôt**, surtout pas `apps/web`, qui est celle de la démo).
9. Ne change pas les commandes de construction : elles sont déjà dans le fichier `vercel.json` du dépôt.
10. Ouvre la section **Environment Variables**.

### Les variables, une par une

Pour chaque ligne : écris le nom **exactement** comme ci-dessous (majuscules, tirets bas), colle la valeur, clique sur **Add**. Laisse les trois environnements cochés (Production, Preview, Development) ou garde au moins **Production**.

11. `DATABASE_URL` : colle l'adresse **pooled** de Neon (`Neon pooled`, celle avec `-pooler` et `sslmode=require`).
12. `JWT_CLES_PRIVEES` : colle la longue ligne `{"keys":[…]}` de l'étape 2.
13. `JWT_EMETTEUR` : `https://appli.vercel.app/api` en remplaçant `appli` par le nom de projet choisi au point 6. On le vérifie au point 25.
14. `JWT_AUDIENCE` : `powersync-planif`
15. `SMTP_HOTE` : **facultative**, seulement si tu as fait l'étape 4 : `smtp-relay.brevo.com`. Sans elle, les points 16 à 18 ne servent à rien : saute-les.
16. `SMTP_EXPEDITEUR` : l'adresse vérifiée chez Brevo (étape 4, point 9). Pour un nom lisible : `Planifications <contact@tonnomdedomaine.fr>`.
17. `SMTP_UTILISATEUR` : l'identifiant SMTP de Brevo (étape 4, point 13).
18. `SMTP_MOT_DE_PASSE` : la clé SMTP de Brevo (étape 4, point 15).
19. `PROXY_DE_CONFIANCE` : `1` (le chiffre un). **Obligatoire** : sans elle, la limite de tentatives de connexion se trompe d'adresse.
20. `VITE_POWERSYNC_URL` : l'adresse de ton instance PowerSync (étape 3, point 18).
21. `VITE_API_URL` : **ne la crée pas**, ou crée-la vide. L'appli appelle alors `/api` sur sa propre adresse.
22. `DEEPSEEK_API_KEY` se pose plus tard, à l'étape 11. Ne crée **pas** `PORT`, `COURRIEL_CONSOLE`, `CORS_ORIGINES`, `SMTP_PORT` ni `SMTP_SECURITE`.

### Déployer

23. Clique sur **Deploy**.
24. Ce que tu dois voir : un écran de construction qui défile (2 à 4 minutes), puis des confettis et « Congratulations ». Si la construction échoue, ouvre le détail rouge et passe à « Que faire si… ».
25. Menu du projet, **Settings**, puis **Domains** : note l'adresse de production (par exemple `https://appli-ferme.vercel.app`). Si elle n'est pas celle que tu as écrite dans `JWT_EMETTEUR`, corrige cette variable (**Settings**, **Environment Variables**, trois points, **Edit**) puis **Deployments**, trois points sur le dernier déploiement, **Redeploy**.
26. Pour la suite, appelons cette adresse `https://<appli>`.

### Vérifier le premier déploiement

27. Dans le navigateur, ouvre `https://<appli>/api/sante`.
28. Ce que tu dois voir : une courte ligne qui contient `"ok":true`.
29. Si tu vois plutôt une page de l'appli, une page 404 ou une erreur, l'adresse `/api/...` n'arrive pas à la fonction : ouvre le projet Vercel, onglet **Logs**, et note le message. Voir « Que faire si… ».
30. Si tu vois `{"erreur":"configuration_invalide"}` : une variable manque ou est mal écrite. L'onglet **Logs** de Vercel donne le **nom** de la variable fautive (jamais sa valeur).
31. Ouvre `https://<appli>/api/.well-known/jwks.json`.
32. Ce que tu dois voir : un texte qui commence par `{"keys":[` avec des champs `kty`, `n`, `e`, `kid`. Il ne doit **pas** contenir de champ `d` : c'est la partie publique de la clé.

---

## Étape 6 — Retour sur PowerSync : donner l'adresse des clés

1. Retourne dans PowerSync, instance **Development** du projet `planifications`, vue **Client Auth**.
2. **JWKS URI** : `https://<appli>/api/.well-known/jwks.json` (la même adresse que celle ouverte au point 31). Ne colle pas les clés elles-mêmes, seulement l'adresse.
3. **Audience** : `powersync-planif` (en toutes lettres, avec le tiret). La documentation de PowerSync ne donne pas le nom exact du champ : cherche « Audience » ou « custom audience » dans cette vue. Sans audience personnalisée, PowerSync refuserait les jetons de l'API.
4. Clique sur **Save and Deploy**.
5. Ce que tu dois voir : la configuration enregistrée, sans erreur.

---

## Étape 7 — Ton premier compte

### Première connexion par mot de passe

On se connecte avec son adresse et un mot de passe, sans aucun mail : rien à attendre dans ta boîte.

- **Compte déjà créé par code** (le tien, créé avant décembre 2026) : tape ton adresse et **choisis** ton mot de passe (10 caractères au moins) à ta première connexion, au plus tard le **31 janvier 2027** ; ton compte garde tout (ferme, données). Fais-le dès la mise en ligne : jusque-là, quelqu'un qui connaîtrait ton adresse pourrait le choisir avant toi.
- **Première fois avec une adresse nouvelle** : tape l'adresse et choisis un mot de passe (10 caractères au moins) : le compte est créé.
- Ensuite, à chaque connexion, la même adresse et le même mot de passe. Après 10 essais ratés en 24 h, l'adresse est bloquée 24 h.

1. Ouvre `https://<appli>` dans le navigateur (de préférence sur ton téléphone, pour la suite).
2. Ce que tu dois voir : l'écran de connexion avec **Adresse e-mail** et **Mot de passe**.
3. Saisis ton adresse et ton mot de passe (choisi à cette première connexion, 10 caractères au moins ; **Afficher** le montre en clair pour vérifier), puis touche **Se connecter**.
4. Garde ce mot de passe dans ton gestionnaire de mots de passe : personne ne peut remettre à zéro celui d'un gérant. Tu peux le changer toi-même : onglet **Ferme**, tout en bas, **Changer mon mot de passe**. Pour un équipier, voir « Donner accès à un salarié », plus bas.
5. Ce que tu dois voir : l'onglet **Aujourd'hui** avec « Aucune ferme sur ce compte pour l'instant », un champ **Nom de la ferme** et un bouton **Créer ma ferme**. Le même écran est proposé dans les onglets **Planches** et **Ferme** (dans **Ferme**, l'export et « Se déconnecter » restent dessous).
   - Si tu lis « Première synchronisation en cours… » : l'appli vérifie d'abord que ton compte n'a pas déjà une ferme. Le formulaire apparaît dès que c'est fait (quelques secondes). S'il n'apparaît pas, voir « La synchro ne part pas » plus bas.
   - Si tu lis « Pas de réseau » : la première création demande du réseau. Le formulaire revient tout seul quand le téléphone capte.
6. Saisis le nom de ta ferme (200 caractères au plus) et touche **Créer ma ferme**. Le fuseau horaire est Europe/Paris. Pour le changer, il n'y a pas encore d'écran : demande-le à Claude.
7. Ce que tu dois voir : « Ferme créée, synchronisation… », puis, au bout de quelques secondes, ta ferme vide (sans les données de la démo) dans l'onglet **Aujourd'hui**. Tu en es le gérant. Si un message s'affiche à la place (« Pas de réseau », « Votre session a expiré », « Ce nom de ferme n'est pas accepté »), ce que tu as tapé reste dans le champ : corrige ou réessaie.
8. Pour vérifier la synchro : ajoute une zone ou une planche (étape 8, ci-dessous), puis ouvre l'appli sur un autre appareil avec la même adresse et le même mot de passe. Au bout de quelques secondes, la zone doit apparaître.
9. Installe l'appli sur le téléphone : elle aura son icône sur l'écran d'accueil, s'ouvrira en plein écran, comme une application, et marchera aussi sans réseau. L'appli le propose elle-même :
    - **Android (Chrome)** : un bandeau « Installer l'appli » apparaît en bas de l'onglet **Aujourd'hui** (jamais pendant une saisie), et la carte **Installer sur ce téléphone** reste dans l'onglet **Ferme**. Touche **Installer l'appli**, puis **Installer** dans la fenêtre du navigateur. Le bouton n'apparaît qu'une fois que Chrome juge l'appli installable : si tu ne le vois pas à la première visite, recharge la page au bout de quelques secondes. Si tu refuses la fenêtre du navigateur, la carte reste : le bouton te rappelle alors le geste du navigateur (menu **⋮**, puis **Installer l'application**).
    - **iPhone (Safari)** : le même bouton ouvre une courte aide : touche **Partager** (le carré avec une flèche, en bas de Safari), puis **Sur l'écran d'accueil**, et **Ajouter**.
    - Une fois l'appli installée et ouverte depuis son icône, la carte et le bandeau ne s'affichent plus. Le bandeau fermé d'un tap (ou après un tap sur « Installer l'appli ») ne revient pas ; la carte de l'onglet **Ferme** reste là tant que l'appli n'est pas installée.

Plus de code par courriel : à chaque nouvelle connexion, ton adresse et ton mot de passe suffisent.

### Donner accès à un salarié

Aucun mail ne part : tu crées un lien et tu l'envoies toi-même (SMS, WhatsApp…). Il faut du réseau. Rien à régler dans Neon, Vercel ni PowerSync : la table arrive avec les migrations (étape 2 ou 2 bis).

1. Onglet **Ferme**, carte **Équipe**, touche **Accès à la ferme**. La ligne n'apparaît que pour un gérant.
2. Sous **Inviter un salarié**, tape son adresse e-mail et choisis son rôle. **Équipier** convient presque toujours ; un **gérant** peut aussi inviter, retirer quelqu'un (sauf le créateur de la ferme) et modifier le plan. Touche **Créer le lien**.
3. Touche **Partager** et choisis la conversation, ou **Copier le lien** pour le coller. Envoie-le à cette personne seulement : qui a le lien peut s'en servir. Il n'est plus affiché une fois l'écran fermé.
4. Le salarié ouvre le lien, choisit son mot de passe (10 caractères au moins) et touche **Rejoindre la ferme**. Le lien sert une fois, pendant 7 jours.
5. Il installe ensuite l'appli, comme au point 9 ci-dessus. **Sur iPhone**, l'appli installée demande de se connecter une nouvelle fois, avec la même adresse et le même mot de passe.

- **Il a déjà un compte avec cette adresse** : l'appli lui demande son mot de passe actuel. S'il ne le connaît pas, invite-le avec une autre adresse.
- **Il part** : dans « Qui a accès », **Retirer**, puis confirme. Il perd l'accès tout de suite ; les données de la ferme s'effacent de son téléphone à sa prochaine connexion au réseau. Ses saisies passées restent, à son nom. Retire aussi sa fiche dans **Équipe de la ferme**.
- **Changer son rôle** : **Passer gérant** ou **Passer équipier**. Il reste toujours au moins un gérant, et personne d'autre que toi ne peut te retirer si tu as créé la ferme. Si tu t'en vas (**Quitter la ferme**), l'appli te demande de choisir le nouveau créateur.
- **Lien envoyé à la mauvaise personne** : **Révoquer**, dans « Liens en attente ».
- **Il voit « Session expirée »** (mot de passe changé, ou il a rejoint une autre ferme) : onglet **Ferme**, **Se reconnecter** tout en haut. Surtout pas « Se déconnecter » : ses saisies pas encore envoyées seraient perdues.
- **Avant un nouveau mot de passe** : si son appli s'ouvre encore, demande-lui d'attendre « À jour » en haut de l'écran. Sur iPhone, le lien s'ouvre dans Safari ; dans l'appli installée, il devra ensuite se reconnecter comme ci-dessus.
- **Mot de passe oublié** : dans « Qui a accès », touche **Nouveau mot de passe** à côté de son adresse et envoie-lui le lien (24 h). L'utiliser déconnecte ses autres téléphones ; un téléphone déjà ouvert peut encore recevoir les données pendant 1 h au plus. Impossible pour toi-même, pour un autre gérant et pour quelqu'un qui travaille aussi dans une autre ferme de l'appli.

---

## Étape 8 — Démarrer sa ferme

Une ferme neuve est vide : ni saison, ni planche, ni série. L'appli le dit et guide, sans tableur, même hors ligne. Compte une vingtaine de minutes pour une première saison utilisable.

1. Ouvre l'onglet **Aujourd'hui**. Ce que tu dois voir : en haut, la carte **Démarrer votre ferme** avec quatre étapes (1. Créer la saison, 2. Ajouter zones et planches, 3. Choisir vos itinéraires, 4. Planifier une première série) et « 0/4 ». La même carte est en haut de l'onglet **Planches**. Chaque étape se coche toute seule quand elle est faite.
   - Tu as déjà un tableur (Elzéard, Excel, CSV) ? Touche **Importer un tableur** en bas de la carte : l'import remplit saisons, zones, planches et séries d'un coup. Tu peux ensuite reprendre ici les étapes qui manquent.
2. Touche **1. Créer la saison**. L'onglet **Ferme** s'ouvre sur **Ma ferme**. Touche **Créer la saison 2026** (l'année en cours) : la saison va du 1er janvier au 31 décembre. Pour d'autres dates, touche la saison, change **Début** ou **Fin**, puis **Enregistrer**. **Nouvelle saison** en ajoute une autre (2027 est proposée).
3. Toujours dans **Ma ferme**, touche **Nouvelle zone** : un nom (« Tunnel 1 », « Champ du bas »), le type d'abri (plein champ, tunnel, serre, hors-sol), et, pour une chapelle ou un sous-îlot, **Dans la zone** (la zone qui la contient). **Enregistrer**.
4. Touche la zone pour l'ouvrir, puis, dans **Ajouter des planches** : le nombre (10), le préfixe du code (« P », ou « T1-P »), la longueur et la largeur en mètres (30 et 0,8 ; la virgule marche). L'appli affiche les codes qu'elle va créer (« P1 à P10 ») ; touche **Ajouter les planches**. Ajouter de nouveau continue la numérotation (P11…). Deux zones peuvent avoir chacune leur « P1 ».
5. Une planche se corrige en la touchant : code, sorte (planche, rang, gouttière avec son nombre de places), longueur, largeur. **Mettre hors service** la retire des nouvelles séries sans effacer son historique ; **Supprimer la planche** n'est possible que si aucune culture ne l'occupe. Une zone ou une saison ne se supprime que vide : l'appli dit ce qui la retient (« 2 planches », « 1 série »).
6. Chaque enregistrement affiche un bandeau vert **Annuler** pendant 10 secondes : un tap défait tout le geste (les 10 planches d'un coup, par exemple).
7. Reviens à **Aujourd'hui** : les étapes 1 et 2 sont cochées. L'étape 3 (**Choisir vos itinéraires**) est facultative : la bibliothèque propose déjà des itinéraires, et **Mes itinéraires** permet de les adapter à ta façon de cultiver.
8. Touche **4. Planifier une première série** : l'onglet **Planches** s'ouvre sur **Nouvelle série**. Choisis la culture, garde l'itinéraire proposé, ajoute une planche, **Planifier la série**. Ce que tu dois voir : la série sur le plan des planches, ses travaux dans **Aujourd'hui**, et la carte **Démarrer votre ferme** disparaît.
   - Tant qu'il manque une saison ou des planches, **Planches** et **Aujourd'hui** le disent avec un bouton qui mène à ce qui manque.

Tout ce que tu crées ici se synchronise tout seul dès que le téléphone capte ; un équipier peut le faire aussi.

Tes données t'appartiennent : l'export complet (JSON et CSV) se fait en un clic depuis l'appli, à tout moment.

---

## Étape 9 — L'agent : son accès en lecture seule à la base (avant de le mettre en service)

L'agent (le serveur MCP, `apps/mcp`) lit ta ferme pour répondre à tes questions. Il se connecte à la base avec un compte à lui, `agent_lecture`, qui ne peut **rien écrire** : même si son adresse fuit, Postgres refuse toute modification. Ce compte est créé par les migrations (étape 2 ou 2 bis), **sans mot de passe** : tant que tu n'en poses pas un, personne ne peut s'en servir. Tu n'as rien à faire ici tant que l'agent n'est pas mis en service.

### Poser le mot de passe du compte `agent_lecture`

1. Dans Neon, menu **SQL Editor** (base `neondb`).
2. Invente un mot de passe long (24 caractères ou plus, lettres et chiffres, sans apostrophe) et enregistre-le dans ton gestionnaire sous `Mot de passe agent_lecture`. Ne le donne jamais à Claude.
3. Colle ceci dans l'éditeur, en remplaçant `MOT_DE_PASSE_ICI` par ce mot de passe (garde les apostrophes autour) :

    ```sql
    ALTER ROLE agent_lecture PASSWORD 'MOT_DE_PASSE_ICI';
    ```

4. Clique sur **Run**. Ce que tu dois voir : un message de réussite. Si `role "agent_lecture" does not exist` : les migrations n'ont pas encore tourné, refais l'étape 2 bis (ou attends le workflow **Migrations de production**) puis recommence.
5. Efface la ligne de l'éditeur (le mot de passe ne doit pas y rester).

### L'adresse à donner au serveur MCP

6. Reprends l'adresse **pooled** de Neon (`Neon pooled`, étape 1) et remplace seulement l'utilisateur et le mot de passe : `postgresql://agent_lecture:MOT_DE_PASSE_ICI@ep-xxxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`, avec ton mot de passe à la place de `MOT_DE_PASSE_ICI`.
7. Enregistre-la dans ton gestionnaire sous `Adresse agent_lecture`. C'est elle, et jamais l'adresse `neondb_owner`, que reçoit le serveur MCP dans sa variable `DATABASE_URL` (avec `JWT_CLES_PUBLIQUES`, `JWT_EMETTEUR`, `JWT_AUDIENCE`, `PLANIF_JETON` et `PLANIF_FERME_ID`, voir `apps/mcp/src/session.ts`). Ne la pose **pas** dans Vercel : l'API garde son adresse à elle.

### Vérifier que l'agent ne peut rien créer

Les migrations retirent à tout le monde des fonctions de Postgres qui permettraient à l'agent d'écrire malgré tout : créer des « objets binaires » ou des messages dans le journal de la base, de quoi remplir le disque. Seuls les comptes de réplication (`powersync_role`) gardent le droit d'écrire dans le journal : PowerSync en a besoin. **Chez Neon, ce retrait peut ne pas prendre** : le compte des migrations (`neondb_owner`) n'est pas forcément propriétaire de ces fonctions. La migration ne s'arrête pas pour autant, elle laisse seulement un avertissement dans le journal du workflow. Seule cette vérification le dit à coup sûr.

8. Toujours dans le **SQL Editor**, colle et lance :

    ```sql
    SELECT p.oid::regprocedure AS fonction,
           has_function_privilege('agent_lecture', p.oid, 'EXECUTE') AS permis,
           CASE WHEN p.proname = 'pg_logical_emit_message' THEN has_function_privilege('powersync_role', p.oid, 'EXECUTE') END AS synchro
      FROM pg_proc p
     WHERE p.pronamespace = 'pg_catalog'::regnamespace
       AND p.proname IN ('lo_create', 'lo_creat', 'lo_from_bytea', 'lo_put', 'lowrite', 'lo_import', 'pg_logical_emit_message');
    ```

9. Ce que tu dois voir : une ligne par fonction (neuf environ, selon la version de Postgres), **toutes** avec `permis` à `f` (faux). Dans la colonne `synchro`, les lignes `pg_logical_emit_message` disent `t` (vrai) : PowerSync garde son droit ; les autres lignes y sont vides.
10. Si une ligne `pg_logical_emit_message` dit `f` dans `synchro` : la synchro est cassée ou va l'être. Relance le bloc `DO` de l'étape 2, point 18, puis cette vérification ; si c'est toujours `f`, préviens Claude.
11. Si une seule ligne dit `t` dans `permis` : le retrait n'a pas pris. Ne mets pas l'agent en service (ne pose pas son mot de passe, ou coupe-le : `ALTER ROLE agent_lecture PASSWORD NULL;`), et préviens Claude en lui recopiant la colonne `fonction` des lignes à `t` (jamais d'adresse ni de mot de passe). Il faudra demander au support Neon de retirer ce droit, ou trouver une autre parade.

Changer ce mot de passe (fuite, doute) : refais les points 1 à 7 avec un nouveau mot de passe. Couper l'accès de l'agent tout de suite : `ALTER ROLE agent_lecture PASSWORD NULL;` dans le **SQL Editor**.

Les migrations automatiques (étape 2 bis) n'ont besoin d'aucun secret de plus : elles créent le compte avec `DATABASE_URL_PRODUCTION` et ne touchent jamais à son mot de passe.

---

## Étape 10 — Sauvegardes chiffrées chaque nuit, hors de Neon

Chaque nuit vers 3 h, le workflow GitHub **Sauvegarde de production** copie toute la base, la **chiffre**, puis la range chez un autre hébergeur que Neon. Il garde 30 jours de copies, et toujours au moins les 7 dernières. Tant que cette étape n'est pas faite, il reste vert mais écrit **`AUCUNE SAUVEGARDE FAITE`**.

Le chiffrement marche avec **deux clés** :

- la **clé publique** ferme le coffre. GitHub l'utilise chaque nuit. Elle n'est pas secrète ;
- la **clé privée** ouvre le coffre. Toi seul l'as. Elle ne se colle **ni dans GitHub, ni dans une conversation** (Claude compris), ni dans un courriel.

**Sans la clé privée, toutes les sauvegardes sont illisibles, pour toujours** : ni Claude, ni GitHub, ni l'hébergeur ne peuvent t'aider. C'est pour cela qu'on la garde à deux endroits.

Prévoir 45 minutes, sur un ordinateur.

### Créer l'espace de stockage (Scaleway, France)

Prix hors taxes, relevés le 22 décembre 2026 : 0,000022 € par Go et par heure (environ 0,016 € par Go et par mois), et 0,000023 € à partir du 1er janvier 2027. Télécharger : 75 Go gratuits par mois. Pas d'offre gratuite permanente, mais un essai de 90 jours. En comptant très large (30 copies de 1 Go), cela fait environ 0,50 € par mois ; tes copies seront bien plus petites. Vérifie le prix du moment sur https://www.scaleway.com/en/pricing/storage/.

1. Ouvre https://console.scaleway.com, crée un compte et termine l'inscription (un moyen de paiement peut être demandé).
2. Crée un **projet** réservé aux sauvegardes : menu des projets, **Create project**, nom : `sauvegardes-ferme`. Il ne contiendra rien d'autre : c'est ce qui limite la clé d'accès à ce seul espace.
3. Vérifie que `sauvegardes-ferme` est le projet affiché en haut, puis menu **Object Storage**, **Create bucket**.
4. Région : **Paris** (`fr-par`). Nom : en minuscules, unique au monde, par exemple `sauvegardes-` suivi de quelques lettres et chiffres au hasard. Visibilité : **Private**. Ne coche ni **versioning** ni **object lock** : ils garderaient les vieilles copies que le ménage efface.
5. Clique sur **Create bucket**. Ce que tu dois voir : l'espace, vide. Note son nom.

### Créer la clé d'accès, limitée à cet espace

6. Menu en haut à droite, **IAM & API keys**, onglet **Applications**, **Create application**, nom : `sauvegarde-github`.
7. Onglet **Policies**, **Create policy**, nom : `sauvegarde-github`. **Principal** : l'application `sauvegarde-github`. Clique sur **Add rules**.
8. **Scope** : **Access to resources**, et choisis **seulement** le projet `sauvegardes-ferme` (jamais « all projects »). **Validate**.
9. Coche ces trois droits et aucun autre : `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite`, `ObjectStorageObjectsDelete`. **Validate**, puis termine la création.
10. Onglet **API keys**, **Generate API key**. **Bearer** : l'application `sauvegarde-github` (pas toi). **Expiration** : **Never**. Usage avec Object Storage : **Yes, set up preferred Project**, puis `sauvegardes-ferme`.
11. **Generate API key**. Scaleway affiche une **access key** et une **secret key**, la seconde **une seule fois** : range les deux dans ton gestionnaire sous `Scaleway sauvegarde`.

Un autre hébergeur européen convient s'il parle « S3 », par exemple **OVHcloud Object Storage** (France) : une région européenne « classique » (pas une « Local Zone », où une clé ouvre tous les espaces du projet), un utilisateur S3 avec le rôle « lecture et écriture » sur ce seul conteneur. Son prix n'a pas pu être vérifié pour ce guide : regarde https://www.ovhcloud.com/fr/public-cloud/prices/.

### Créer le compte de lecture dans Neon

La sauvegarde lit la base avec un compte à elle, `sauvegarde_lecture`, qui ne peut **rien écrire ni effacer** : si son adresse fuitait un jour de GitHub, personne ne pourrait abîmer ta base avec (il lit tout, en revanche : elle reste un secret).

12. Dans Neon, projet `planifications`, menu **SQL Editor**. Colle `SHOW server_version;` et **Run**. Ce que tu dois voir : un numéro qui commence par **17** (ou 16). S'il commence par 18 ou plus, arrête-toi et demande à Claude de relever la version de l'outil de copie : l'outil actuel (17) refuserait de lire ta base. À refaire si Neon change la version un jour ; la nuit serait alors rouge, avec « la base est passée à PostgreSQL … ».
13. Invente un mot de passe long (24 caractères ou plus, **lettres et chiffres seulement**) et enregistre-le sous `Mot de passe sauvegarde_lecture`.
14. Colle ceci, en remplaçant `MOT_DE_PASSE_ICI` (garde les apostrophes), puis **Run** :

    ```sql
    CREATE ROLE sauvegarde_lecture LOGIN PASSWORD 'MOT_DE_PASSE_ICI';
    ALTER ROLE sauvegarde_lecture SET default_transaction_read_only = on;
    ALTER DEFAULT PRIVILEGES GRANT USAGE ON SCHEMAS TO sauvegarde_lecture;
    ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO sauvegarde_lecture;
    ALTER DEFAULT PRIVILEGES GRANT SELECT ON SEQUENCES TO sauvegarde_lecture;
    DO $$
    DECLARE s text;
    BEGIN
      FOR s IN SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema' AND pg_has_role(nspowner, 'USAGE') LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO sauvegarde_lecture', s);
        EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO sauvegarde_lecture', s);
        EXECUTE format('GRANT SELECT ON ALL SEQUENCES IN SCHEMA %I TO sauvegarde_lecture', s);
      END LOOP;
    END $$;
    ```

    Il lit toutes les tables de ton compte, celles d'aujourd'hui et celles que les prochaines mises à jour créeront. Si Neon répond `role "sauvegarde_lecture" already exists` : le compte existe déjà ; sur la première ligne, remplace `CREATE` par `ALTER` et relance tout le bloc (le mot de passe devient celui que tu viens d'écrire). Si la base contient un jour un schéma **avec des tables** qui appartient à un autre compte (une extension de Neon, par exemple), ce bloc le laisse de côté et la copie échoue : la nuit est rouge, donc visible, et rien n'est perdu en silence ; préviens Claude. Si Neon affiche une autre erreur : ne force pas, préviens Claude (sans mot de passe), et en attendant utilise au point 15 l'adresse directe habituelle : la sauvegarde marche aussi avec elle. Efface ensuite le texte de l'éditeur.
15. Reprends l'adresse **directe** de Neon (`Neon directe`, sans `-pooler`) et remplace l'utilisateur et le mot de passe : `postgresql://sauvegarde_lecture:MOT_DE_PASSE_ICI@ep-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`. Enregistre-la sous `Adresse sauvegarde_lecture`.

### Créer ta paire de clés

L'outil s'appelle `age`. On le télécharge à son adresse officielle, et on vérifie que le fichier est le bon. À faire sur **ton** ordinateur, pas dans Codespaces (ce sont les machines de GitHub).

16. **Sur Windows** : menu Démarrer, écris `PowerShell`, ouvre-le, puis colle ces lignes une par une :

    ```powershell
    mkdir $HOME\cles-ferme; cd $HOME\cles-ferme
    curl.exe -LO https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-windows-amd64.zip
    (Get-FileHash age-v1.3.2-windows-amd64.zip).Hash -eq "f48d8f8f9ebe903ab5027ed067652f2cc1db94bc206976430133b905dcd8e8c7"
    ```

    La dernière doit répondre **`True`**. Si c'est `False`, arrête-toi et préviens Claude. Sinon, continue :

    ```powershell
    Expand-Archive age-v1.3.2-windows-amd64.zip .
    .\age\age-keygen.exe -pq -o cle-privee.txt
    .\age\age-keygen.exe -y -o cle-publique.txt cle-privee.txt
    ```

    **Sur Mac** : ouvre **Terminal** et colle ces lignes une par une (Mac à puce Apple, M1 ou plus récent ; pour un Mac Intel, demande les lignes à Claude) :

    ```
    mkdir -p ~/cles-ferme && cd ~/cles-ferme
    curl -LO https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-darwin-arm64.tar.gz
    echo "e2020b073c44f692685a24d6abc378817eb81ffaaf49fd0531ef8565f767f2f5  age-v1.3.2-darwin-arm64.tar.gz" | shasum -a 256 -c
    ```

    La dernière doit répondre **`OK`**. Si c'est `FAILED`, arrête-toi et préviens Claude. Sinon, continue :

    ```
    tar xzf age-v1.3.2-darwin-arm64.tar.gz
    ./age/age-keygen -pq -o cle-privee.txt
    ./age/age-keygen -y -o cle-publique.txt cle-privee.txt
    ```

17. Ce que tu dois voir : un dossier `cles-ferme` (dans ton dossier personnel) avec `cle-privee.txt` (elle contient une ligne `AGE-SECRET-KEY-…`) et `cle-publique.txt` (une très longue ligne, environ 2000 caractères, qui commence par `age1pq1`). L'option `-pq` fait des clés qui résisteront aussi aux ordinateurs de demain.
18. Range la clé privée à **deux endroits différents**, tout de suite :
    - dans ton gestionnaire de mots de passe : la ligne `AGE-SECRET-KEY-…` entière, dans une note `Clé privée des sauvegardes` ;
    - hors de l'ordinateur : sur une clé USB rangée au sec, ou recopiée à la main sur papier, avec les papiers importants.
19. **Vérifie chaque copie**, car une lettre fausse rend tout illisible. Dans le dossier `cles-ferme`, crée avec le Bloc-notes (sur Mac, TextEdit, menu **Format**, **Convertir au format Texte**) un fichier `verif.txt`. Mets-y la ligne reprise **depuis ta copie** (collée depuis le gestionnaire, puis une seconde fois tapée depuis le papier), enregistre, et lance dans la même fenêtre :

    Sur Windows (réponse attendue : `True`) :

    ```powershell
    (.\age\age-keygen.exe -y verif.txt) -eq (Get-Content cle-publique.txt)
    ```

    Sur Mac (réponse attendue : `OK`) :

    ```
    [ "$(./age/age-keygen -y verif.txt)" = "$(cat cle-publique.txt)" ] && echo OK || echo DIFFERENT
    ```

    Pour une clé USB, compare directement son fichier (mets son chemin à la place de `verif.txt`).
20. Quand les deux copies sont bonnes, supprime `cle-privee.txt` et `verif.txt` de l'ordinateur et vide la corbeille. Garde `cle-publique.txt`.

### Poser les réglages dans GitHub

Ils vont dans un environnement **à part**, `sauvegarde`. Ne touche pas à `production` ni à ses protections : une approbation y protège tes migrations, alors qu'ici elle bloquerait la copie chaque nuit en attendant ton clic.

21. Ouvre https://github.com/thoy-le-duc/Planifications/settings/environments. **New environment**, nom : `sauvegarde`, **Configure environment** (s'il est déjà dans la liste, clique dessus).
22. **Deployment branches and tags** : **Selected branches and tags**, **Add deployment branch or tag rule**, écris `main`, **Add rule**. Ce que tu dois voir : une seule règle, `main`. Ne coche **pas** « Required reviewers » ici. Fais ce point **avant** de poser les secrets.
23. Rubrique **Environment secrets**, **Add environment secret**, quatre fois :
    - `DATABASE_URL_PRODUCTION` : l'`Adresse sauvegarde_lecture` du point 15 (même nom que dans `production`, mais une autre adresse ; celle de `production` ne change pas) ;
    - `SAUVEGARDE_CLE_PUBLIQUE` : toute la ligne de `cle-publique.txt`, qui commence par `age1`. **Jamais** `AGE-SECRET-KEY-…` ;
    - `SAUVEGARDE_S3_CLE_ID` : l'access key du point 11 ;
    - `SAUVEGARDE_S3_CLE_SECRETE` : la secret key du point 11.
24. Rubrique **Environment variables**, **Add environment variable**, trois fois :
    - `SAUVEGARDE_S3_ADRESSE` : `https://s3.fr-par.scw.cloud`
    - `SAUVEGARDE_S3_REGION` : `fr-par`
    - `SAUVEGARDE_S3_ESPACE` : le nom de l'espace, point 5.

### Première copie, à la main

25. Onglet **Actions**, à gauche **Sauvegarde de production**, **Run workflow**, branche `main`, **Run workflow**.
26. Au bout de deux à trois minutes, ouvre la ligne : l'étape « Sauvegarde chiffrée, ou arrêt propre si les réglages sont absents » doit dire **`Sauvegarde rangée et vérifiée : planif-….dump.age`**. Vert avec `AUCUNE SAUVEGARDE FAITE` : les réglages ne sont pas posés, ou pas dans l'environnement `sauvegarde`.
27. Dans Scaleway, ouvre l'espace : la copie `….dump.age` y est, avec son petit voisin `….dump.age.lignes`.

Ensuite, tout est automatique. Claude regarde les 7 derniers passages au début de chaque session et te prévient si l'un d'eux est rouge, ou si le dernier a plus de 48 heures. Jette aussi un œil toi-même **une fois par mois** : GitHub n'envoie ses alertes d'échec qu'à la dernière personne qui a modifié l'horaire (pas forcément toi), et sur un dépôt public il arrête les tâches de nuit après 60 jours sans activité (bouton **Enable workflow** pour relancer).

**De temps en temps** (par exemple chaque début de mois), télécharge depuis Scaleway la copie la plus récente (`….dump.age` et son voisin `….lignes`) et garde-la sur ton ordinateur ou une clé USB. Elle est chiffrée, donc sans risque, et elle te reste même si le compte Scaleway est fermé ou sa clé volée. Ne la range pas à côté de la clé privée.

### Essayer une restauration

Une sauvegarde jamais essayée n'est pas une sauvegarde. Fais-le une fois maintenant, puis une fois par an. On restaure dans un projet Neon **neuf et vide**, jamais dans `planifications`. Le script refuse de toute façon une base qui contient déjà des tables.

28. Dans Neon, **New project**, nom `essai-restauration`, région **Europe (Frankfurt)**, la **même version de Postgres** qu'au point 12, ou plus récente. **Connect**, décoche **Connection pooling**, et copie l'adresse. Vérifie bien le nom du projet en haut.
29. Dans Scaleway, télécharge le fichier `planif-….dump.age` le plus récent et, dans le même dossier, son petit voisin `planif-….dump.age.lignes` (il contient seulement quatre nombres, qui servent à vérifier la copie ; sans lui, la restauration marche aussi). Remets aussi `cle-privee.txt` dans le dossier `cles-ferme`, depuis ton gestionnaire.
30. Prépare la fenêtre de commandes. Garde-la ouverte jusqu'au point 32.

    **Sur Windows**, il faut un petit Linux, une seule fois : ouvre PowerShell **en administrateur**, écris `wsl --install -d Ubuntu-24.04`, redémarre, puis ouvre **Ubuntu** depuis le menu Démarrer et choisis un nom et un mot de passe. Dans Ubuntu :

    ```
    git clone https://github.com/thoy-le-duc/Planifications && cd Planifications
    bash scripts/sauvegarde/installer-outils.sh
    export PG_BIN=/usr/lib/postgresql/17/bin
    ```

    **Sur Mac**, avec Homebrew (https://brew.sh), dans **Terminal**, en commençant bien par `bash` :

    ```
    bash
    git clone https://github.com/thoy-le-duc/Planifications && cd Planifications
    brew install postgresql@17
    export PG_BIN="$(brew --prefix)/opt/postgresql@17/bin" PATH="$HOME/cles-ferme/age:$PATH"
    ```

31. Dans la même fenêtre, donne l'adresse de la base **d'essai**, sans qu'elle s'affiche (écris la ligne, Entrée, colle l'adresse, Entrée) :

    ```
    read -rs -p "Adresse de la base d'essai : " DATABASE_URL_RESTAURATION && export DATABASE_URL_RESTAURATION
    ```

32. Lance la restauration. Remplace les deux chemins par les tiens : sur Mac, tu peux faire glisser les fichiers dans la fenêtre ; sous Windows, `C:\Users\Toi\Downloads` s'écrit `/mnt/c/Users/Toi/Downloads`.

    ```
    bash scripts/sauvegarde/restaurer.sh CHEMIN/planif-….dump.age CHEMIN/cle-privee.txt
    ```

33. Ce que tu dois voir : **`Restauration terminée : … tables.`**, puis **`Comptage conforme à celui de la sauvegarde`** avec le nombre de fermes, de séries, d'événements et d'emplacements, la liste des comptes fermés, à rouvrir (rien à faire pour un essai) et peut-être une ligne sur des droits non repris (normal aussi). Si c'est un échec, corrige ce que dit le message, puis recommence dans une base neuve ; les comptes qu'il dit avoir créés peuvent rester.
34. Dans Neon, projet `essai-restauration`, menu **Tables** : ouvre `ferme` et `serie`, tu dois retrouver ta ferme et tes cultures.
35. Range : supprime le projet `essai-restauration` (**Settings**, **Delete**, en relisant bien le nom), et `cle-privee.txt` de l'ordinateur.

### La copie a fondu

Le workflow est rouge avec « elle a trop baissé » : la copie du jour est rangée, mais elle a perdu beaucoup par rapport au mois écoulé, en poids ou en nombre de fermes, de séries, d'événements ou d'emplacements (le message dit quoi, par exemple `serie : -100 %`). Supprimer une série ou une vieille saison **dans l'appli** ne déclenche jamais ce message : l'appli les marque supprimées sans les effacer. Aucune ancienne copie n'est effacée tant que ce n'est pas réglé, et chaque nuit reste rouge.

- **Dans tous les cas, d'abord** : télécharge depuis Scaleway la **dernière bonne copie**, celle d'avant la première nuit rouge (`….dump.age` et son voisin `….lignes`), et garde-la sur ton ordinateur ou une clé USB. L'alerte peut s'éteindre toute seule si tu ressaisis des données (la table regrossit) ; le ménage reprend alors, et les copies d'avant la perte finissent par partir. Une nuit redevenue verte ne veut donc pas dire que ce qui a disparu est revenu.
- **Tu n'as rien supprimé de gros** : c'est peut-être une perte de données. Ne supprime rien, note l'heure, et préviens Claude tout de suite.
- **C'est voulu** (gros ménage fait directement dans la base, avec Claude) : crée sur ton ordinateur un fichier texte dont le **nom** est `planif-baisse-voulue-AAAAMMJJ.txt`, avec la date de la **première nuit rouge** (par exemple `planif-baisse-voulue-20270115.txt` ; si Windows en fait `.txt.txt`, ça marche aussi), écris-y un mot (« voulu »), et dépose-le dans l'espace Scaleway (**Files**, glisser-déposer). Relance le workflow (point 25) : il redevient vert, et les anciennes copies s'effacent de nouveau à 30 jours. Laisse ce fichier en place. S'il reste rouge et qu'une grosse copie a été faite ce jour-là avant la suppression, mets la date du lendemain et relance le lendemain.

**Ce que cette alerte ne voit pas** : des données changées ou marquées supprimées par erreur (leur nombre ne bouge pas), une petite perte (moins d'un quart des séries ou des emplacements), une perte lente, ou une perte dans une autre table (stock, équipe…) si le poids change peu. Vert veut dire « la copie est faite et n'a pas fondu », pas « tout est juste ». Si quelque chose manque dans l'appli, préviens Claude sans attendre : les copies ne remontent qu'à 30 jours.

### Voie de secours, sans nos scripts

Une copie est un fichier `age` ordinaire. Si le dépôt ou ses scripts ne sont plus là, deux outils standard suffisent sur n'importe quel ordinateur : `age` (https://github.com/FiloSottile/age) et le client PostgreSQL 17 ou plus récent. Rien ici ne se sert du dépôt.

D'abord les deux outils. Prends `age` à cette adresse et pas avec `apt install age` : il faut la version **1.3 ou plus récente**, les plus anciennes refusent ta clé (`-pq`).

**Sur Windows**, dans **Ubuntu** (à installer comme au point 30) :

```
curl -LO https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-linux-amd64.tar.gz
echo "cbe24006683f8eb669266162894b9a522a1af52f2665fbc63a4bb032ed26ac10  age-v1.3.2-linux-amd64.tar.gz" | sha256sum -c
tar xzf age-v1.3.2-linux-amd64.tar.gz && export PATH="$PWD/age:$PATH"
sudo apt update && sudo apt install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt install -y postgresql-client-17
export PG_BIN=/usr/lib/postgresql/17/bin
```

**Sur Mac** (puce Apple), avec Homebrew, dans **Terminal** :

```
bash
curl -LO https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-darwin-arm64.tar.gz
echo "e2020b073c44f692685a24d6abc378817eb81ffaaf49fd0531ef8565f767f2f5  age-v1.3.2-darwin-arm64.tar.gz" | shasum -a 256 -c
tar xzf age-v1.3.2-darwin-arm64.tar.gz && export PATH="$PWD/age:$PATH"
brew install postgresql@17
export PG_BIN="$(brew --prefix)/opt/postgresql@17/bin"
```

La vérification doit répondre **`OK`**, et `age --version` doit afficher `v1.3.2`. Si la base sauvegardée était en Postgres 18 ou plus, remplace 17 par ce numéro partout.

Puis, dans la même fenêtre, l'adresse d'une base **neuve et vide** (point 28 ; colle-la, rien ne s'affiche), et la restauration :

```
read -rs -p "Adresse de la base neuve : " DATABASE_URL_RESTAURATION && export DATABASE_URL_RESTAURATION
age --decrypt -i CHEMIN/cle-privee.txt -o copie.dump CHEMIN/planif-….dump.age
"$PG_BIN/pg_restore" --no-owner --no-privileges --single-transaction --exit-on-error --dbname="$DATABASE_URL_RESTAURATION" copie.dump
rm copie.dump
```

La ligne `age` refuse une copie abîmée ou une mauvaise clé. La ligne `pg_restore` ne dit rien si tout va bien, et n'écrit rien si elle échoue. Toutes les données reviennent, mais pas les comptes ni leurs droits : demande à Claude de les reposer avant de rebrancher la synchro et l'agent. `copie.dump` contient ta ferme **en clair** : efface-le bien, c'est la dernière ligne.

### Si la vraie base est perdue

Ne supprime rien, et préviens Claude avant de commencer (sans adresse, sans clé) : il t'accompagne. Dans l'ordre :

1. Neon : un projet **neuf**, réplication logique activée (étape 1), puis la restauration (points 29 à 33) avec son adresse directe.
2. Les mots de passe ne sont pas dans une sauvegarde : les comptes existent, mais fermés (le script les nomme). Rouvre-les dans le **SQL Editor** du nouveau projet, avec un nouveau mot de passe différent pour chacun (lettres et chiffres, rangés dans ton gestionnaire). Laisse `agent_lecture` fermé si l'agent n'est pas en service.

    ```sql
    ALTER ROLE powersync_role WITH LOGIN REPLICATION PASSWORD 'MOT_DE_PASSE_ICI';
    ALTER ROLE sauvegarde_lecture WITH LOGIN PASSWORD 'MOT_DE_PASSE_ICI';
    ALTER ROLE agent_lecture WITH LOGIN PASSWORD 'MOT_DE_PASSE_ICI';
    ```

3. Toujours là, lance le bloc `DO` de l'étape 2, point 18 (seulement de `DO $$` à `END $$;`), puis la vérification de l'étape 9, points 8 à 11.
4. Remplace l'adresse partout : `DATABASE_URL` dans Vercel (adresse pooled, puis **Redeploy**), `DATABASE_URL_PRODUCTION` dans GitHub (deux fois : adresse directe dans `production`, adresse directe de `sauvegarde_lecture` dans `sauvegarde`), la connexion de PowerSync (étape 3, points 7 à 11).
5. Ce qui a été saisi après la dernière copie manque sur le serveur. Les téléphones l'ont peut-être encore : **ne déconnecte aucun téléphone et ne réinstalle pas l'appli** avant d'en avoir parlé avec Claude.

Sources, consultées le 22 décembre 2026 : [prix Scaleway](https://www.scaleway.com/en/pricing/storage/) et [hausse de janvier 2027](https://www.scaleway.com/en/blog/navigating-the-hardware-supercycle-and-impact-on-scaleway-pricing/), [créer un espace](https://www.scaleway.com/en/docs/object-storage/buckets/create-a-bucket/), [droits](https://www.scaleway.com/en/docs/iam/policies-permissions/permission-sets/), [clés d'accès](https://www.scaleway.com/en/docs/iam/credentials/create-api-keys/), [droits OVHcloud](https://docs.ovhcloud.com/en/guides/storage-and-backup/object-storage/s3-identity-and-access-management), [tâches planifiées GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), [rôles et droits chez Neon](https://neon.com/docs/manage/roles), [age](https://github.com/FiloSottile/age).

---

## Étape 11 — DeepSeek : l'assistant de l'onglet Dicter (facultatif)

Tu parles au téléphone, l'appli prépare les écritures, tu valides. La mise en forme de la phrase est faite par DeepSeek, appelé par notre serveur, jamais par ton téléphone. **Service payant à l'usage**, prépayé.

### Ce qui part chez DeepSeek, et ce qui n'y part pas

- **Part** : la phrase dictée, et les noms de ta ferme qui servent à la comprendre (zones, codes de planches, cultures, variétés). DeepSeek est une société chinoise : ces mots sortent d'Europe. L'appli demande ton accord avant le premier envoi ; « Retirer mon accord » l'arrête.
- **Ne part pas** : ton nom, ton adresse e-mail, le nom de la ferme, tes dates, tes quantités, ton stock, tes notes, les données d'une autre ferme. Évite de dicter le nom d'une personne.
- Le son de ta voix ne passe pas par nous : c'est la reconnaissance vocale de ton téléphone (Apple ou Google, qui peuvent s'aider de leurs serveurs).
- Notre serveur ne garde ni la phrase ni la réponse, seulement le **nombre** de jetons de chaque appel, pour suivre le coût. Au plus 30 phrases par heure et par compte.

### Créer la clé

1. Va sur https://platform.deepseek.com et crée un compte.
2. Ouvre **Top up** et ajoute une petite somme, la plus petite proposée.
3. Ouvre **API keys**, **Create new API key**, nomme-la `planifications`. La clé n'est montrée **qu'une fois** : copie-la dans ton gestionnaire sous `DeepSeek clé`. Ne l'écris ni dans un message, ni dans le dépôt, ni dans une conversation avec Claude.

### Fixer un plafond de dépense

4. Le compte est **prépayé** : le crédit ajouté est le plafond. N'active aucun rechargement automatique. Crédit épuisé, DeepSeek refuse les appels : l'onglet Dicter dit « assistant indisponible » et rien d'autre ne s'arrête.
5. Ordre de grandeur, d'après leurs prix de décembre 2026 : bien moins d'un centime par phrase. La page **Usage** du site montre la dépense ; les prix sont sur https://api-docs.deepseek.com/quick_start/pricing.

### Poser la clé dans Vercel

6. Vercel, projet de l'appli, **Settings**, **Environment Variables**. Nom : `DEEPSEEK_API_KEY`. Valeur : la clé. Coche **Production** seulement et active **Sensitive**, puis **Save**.
7. Onglet **Deployments**, dernier déploiement, menu « … », **Redeploy**.
8. Premier essai, dans l'appli, onglet **Dicter**, après **J'accepte**. Écris ou dis, avec une de tes zones et une culture de ta bibliothèque : « **Aujourd'hui j'ai planté des tomates en E1, planche 1, et lundi prochain je sème du radis planche 2** ». Touche **Envoyer**. En quelques secondes, tu dois voir **deux lignes** :
   - « Plantation, Tomate, E1 · planche P1, Planté aujourd'hui » avec la date du jour ;
   - « Semis, Radis, E1 · planche P2, À semer en place (ou en pépinière) le lun. » avec la date de lundi prochain.

   Une ligne orange n'est pas une panne : l'appli demande ce qu'elle n'a pas pu trancher (culture absente de ta bibliothèque, planche déjà prise, semis en place ou en pépinière). Termine par **Abandonner** : rien n'est écrit.
   Si tu vois « pas encore configuré », la clé n'est pas lue : refais les points 6 et 7. « Indisponible » : crédit épuisé, clé refusée ou DeepSeek en panne ; l'onglet **Logs** de Vercel donne le statut (402 : crédit, 401 : clé). « N'a pas compris » : envoie-moi la phrase.
9. Clé perdue ou montrée par erreur : supprime-la dans **API keys**, crées-en une autre et refais les points 6 et 7.

---

## Ce qui reste gratuit et ses limites

**Chiffres relevés sur les sites officiels en octobre 2026.** Les offres gratuites changent : revérifie la page indiquée avant de compter dessus.

| Service | Ce qui est gratuit | Limite à surveiller | Où vérifier |
| --- | --- | --- | --- |
| Neon (Free) | 1 Go de stockage par projet, 100 heures de calcul (CU-heures) par projet, 5 Go de transfert sortant | le calcul s'endort après 5 minutes sans usage (la première requête après une pause prend une à deux secondes de plus). Si le plafond d'heures est atteint, la base s'arrête jusqu'au mois suivant | https://neon.com/pricing |
| PowerSync Cloud (Free) | 2 instances, 2 Go synchronisés par mois, 500 Mo hébergés, 50 clients connectés en même temps au maximum | une instance sans activité est désactivée après une à deux semaines (la page est contradictoire) : la réactiver depuis le tableau de bord. Assistance par la communauté seulement | https://www.powersync.com/pricing |
| Brevo (Free) | 300 courriels par jour | un code de connexion = un courriel : très largement suffisant pour une ferme | https://www.brevo.com/free-smtp-server |
| Vercel (Hobby) | 1 million d'appels de fonction, 100 Go de transfert, 4 heures de calcul actif par mois, 100 déploiements par jour | usage **non commercial** uniquement (confirmé par Vercel) : parfait pour tester, à revoir pour vendre le service. Les journaux (Logs) ne sont gardés qu'**une heure** : regarde-les tout de suite après une erreur | https://vercel.com/docs/plans/hobby |
| GitHub Codespaces | 120 heures-cœur par mois (soit 60 heures sur la petite machine à 2 cœurs) et 15 Go-mois de stockage, compte GitHub gratuit | supprime le codespace après usage (étape 2, point 21) | https://docs.github.com/en/billing/concepts/product-billing/github-codespaces |

Tant que tu es seul à tester avec ta ferme, tu n'approcheras aucune de ces limites. Si un service t'écrit qu'un quota est presque atteint, note-le et préviens Claude : on verra alors pour une offre payante (« on verra pour du sérieux plus tard »).

---

## Que faire si…

**« Adresse ou mot de passe incorrect. »**
1. Vérifie l'adresse et le mot de passe (touche **Afficher**). Majuscules et espaces comptent.
2. Après 10 essais ratés en 24 h, l'appli dit « Trop d'essais » : attends le délai affiché. Il n'y a pas encore de « mot de passe oublié » : en cas de perte, demande à Claude un ticket.

**Je ne reçois pas le code à 6 chiffres** (seulement si `SMTP_HOTE` est posée ; l'écran de l'appli ne propose plus le code).
1. Regarde les indésirables, puis attends deux minutes.
2. Dans Brevo, menu **Transactional**, puis **Logs** : le message y est-il ? S'il est « Blocked » ou « Rejected », l'adresse d'envoi n'est pas vérifiée (étape 4, points 4 à 8).
3. S'il n'y a aucune ligne dans Brevo : dans Vercel, onglet **Logs** (journaux gardés une heure seulement : refais une demande de code juste avant), cherche un message d'envoi en échec. Vérifie `SMTP_UTILISATEUR`, `SMTP_MOT_DE_PASSE` (la clé SMTP, pas le mot de passe de ton compte Brevo) et `SMTP_EXPEDITEUR`.
4. Après toute correction d'une variable : **Deployments**, trois points, **Redeploy**.

**La synchro ne part pas (rien n'apparaît sur l'autre appareil).**
1. Dans PowerSync, l'instance est-elle en marche (pastille verte) et la connexion à la base valide ? Sinon refais l'étape 3, points 7 à 11.
2. Y a-t-il une erreur dans les règles ? Onglet **Actions** de GitHub, **Règles de synchro PowerSync** : le dernier passage est-il vert, et a-t-il vraiment déployé (« Règles de synchro déployées. ») et non seulement constaté l'absence des secrets (étape 3 bis) ?
3. L'adresse des clés (étape 6) est-elle exacte ? Ouvre-la toi-même dans le navigateur : elle doit afficher des clés.
4. `VITE_POWERSYNC_URL` est-elle bien posée dans Vercel ? Une variable `VITE_…` n'agit qu'au moment de la construction : après l'avoir changée, il faut **Redeploy**.
5. `JWT_AUDIENCE` (Vercel) et l'audience de PowerSync doivent être identiques : `powersync-planif`.

**`/api/sante` répond une erreur ou une page de l'appli.**
1. Vercel, onglet **Deployments** : le dernier déploiement est-il « Ready » ?
2. Vercel, **Settings**, **General** : **Root Directory** doit être la racine du dépôt (vide ou `./`), pas `apps/web`.
3. Vercel, onglet **Logs** (filtre Functions) : y a-t-il une fonction `api/[...route]` ? Si non, note la construction : le fichier `vercel.json` n'a pas été pris en compte.
4. Ouvre `/api/nexiste` : tu dois voir une réponse 404 **de l'API** (un petit texte), pas la page de l'appli. Si c'est la page de l'appli, la réécriture vers la fonction ne passe pas ; dis-le à Claude avec l'adresse exacte.
5. Si l'API répond mais avec un chemin décalé (la fonction ne reconnaît pas `/api/sante`), c'est le point que ce premier déploiement devait vérifier : note l'adresse testée et le texte reçu et transmets-les à Claude. Ne bricole pas la configuration.

**La fonction est en erreur (`configuration_invalide`, erreur 500).**
1. Vercel, onglet **Logs** : le message donne le **nom** de la variable qui manque ou est mal écrite.
2. Corrige-la (**Settings**, **Environment Variables**) puis **Redeploy**.
3. Cas fréquents : `JWT_CLES_PRIVEES` coupée en collant (elle doit tenir en une ligne qui finit par `}]}`), `SMTP_MOT_DE_PASSE` trop courte (moins de 12 caractères : ce n'est pas la bonne clé), `PROXY_DE_CONFIANCE` autre chose que `1` ou `0`.
4. Un avertissement qui parle de `PROXY_DE_CONFIANCE` absente : pose-la à `1`.

**La construction échoue sur Vercel.**
1. Ouvre le déploiement en rouge, descends tout en bas du journal et copie les dix dernières lignes (sans variable ni adresse de base).
2. Transmets-les à Claude, avec le nom du projet. Cela vient presque toujours du code, pas de toi.

**Le workflow « Migrations de production » est rouge (onglet Actions).**
1. Ouvre-le : l'étape « Migrations, ou arrêt propre si le secret est absent » donne le code et le message de l'erreur (jamais l'adresse, l'hôte ni l'utilisateur). Rien d'autre n'a été tenté.
2. Erreur de connexion ou d'authentification : le secret contient peut-être l'adresse pooled, une adresse tronquée ou un ancien mot de passe ; remplace-le (étape 2 bis), puis **Re-run jobs**.
3. Autre erreur : transmets-la à Claude (le message, sans adresse). En attendant, l'appli continue de tourner sur l'ancienne version des tables.

**Le workflow « Règles de synchro PowerSync » est rouge (onglet Actions).**
1. Ouvre-le. « mal formé » ou « absent » : recolle le secret nommé (étape 3 bis, points 7 et 8), puis **Re-run jobs**.
2. « Instance … was not found or is not accessible with the current token » : lis le **Diagnostic du jeton** en bas du journal. « jeton refusé » ou « le jeton ne voit pas cette instance » : crée un autre jeton, connecté au compte et à l'organisation de l'instance (étape 3 bis, points 1 à 3), et remplace `POWERSYNC_ADMIN_TOKEN`. « instance attendue : visible » : le jeton est bon, vérifie `POWERSYNC_INSTANCE_ID`, `POWERSYNC_ORG_ID` et `POWERSYNC_PROJECT_ID` (points 5 bis et 8 bis).
3. Règles refusées par PowerSync (validation en échec) : rien n'a été déployé, les téléphones gardent les anciennes règles. Transmets le message à Claude : cela vient du code, pas de toi.

**Le workflow « Sauvegarde de production » est rouge (onglet Actions).**
1. Ouvre-le : le message rouge donne la cause, sans adresse ni clé. « réglages manquants » ou « mal formée » : recolle le réglage nommé (étape 10, points 23 et 24), puis **Re-run jobs**.
2. « compte ou mot de passe refusé par la base » : `DATABASE_URL_PRODUCTION` de l'environnement `sauvegarde` n'est plus à jour (étape 10, point 15). « accès refusé par le stockage » : la clé Scaleway ou ses droits (étape 10, points 7 à 11).
3. « contient une clé PRIVÉE » : tu as collé la mauvaise clé, considère-la comme connue de tous (tant que le dépôt est public, ses journaux le sont aussi). Dans l'ordre : ouvre ce passage dans **Actions**, bouton **…** en haut à droite, **Delete all logs** ; refais une paire de clés (étape 10, points 16 à 20) et remplace `SAUVEGARDE_CLE_PUBLIQUE` ; relance le workflow. Les **anciennes copies** faites avec cette clé sont à considérer comme ouvrables : garde l'ancienne clé privée le temps d'avoir 7 nouvelles copies réussies, puis efface les anciennes de Scaleway et de ton ordinateur. Change aussi la clé d'accès Scaleway (points 10 et 11).
4. « aucune ferme » : ta base est vide, ou l'adresse n'est pas la bonne. Rien n'a été effacé : ne touche à rien et préviens Claude. « a trop baissé » : étape 10, « La copie a fondu ».
5. « la base est passée à PostgreSQL … » : demande à Claude de relever la version de l'outil de copie.
6. « mais le ménage des anciennes a échoué » : la copie du jour est bien faite, rien ne presse.
7. Autre message : transmets-le à Claude. Une nuit rouge n'efface aucune ancienne sauvegarde.

**Les migrations échouent (étape 2, à la main en secours).**
1. `DATABASE_URL absente` : refais la saisie cachée (points 6 à 8).
2. Erreur de connexion ou d'authentification : tu as peut-être collé l'adresse pooled ou une adresse tronquée ; recopie l'adresse **directe**.
3. Tu peux relancer la commande sans risque : les migrations déjà passées ne sont pas rejouées.

**J'ai collé un secret au mauvais endroit (conversation, ticket, fichier du dépôt).**
1. Considère-le comme perdu et change-le tout de suite : mot de passe Neon (**Roles**, trois points, **Reset password**), clé SMTP Brevo (supprime-la et crée-en une autre), clés de signature (génère-en une nouvelle à l'étape 2). Après un nouveau mot de passe Neon, remplace aussi le secret `DATABASE_URL_PRODUCTION` (étape 2 bis). Un jeton PowerSync : révoque-le sur https://dashboard.powersync.com/account/access-tokens, crée-en un autre et remplace `POWERSYNC_ADMIN_TOKEN` (étape 3 bis).
2. Mets la nouvelle valeur dans Vercel et **Redeploy**. Un changement de `JWT_CLES_PRIVEES` déconnecte tout le monde : on se reconnecte avec un nouveau code.
3. Un secret écrit dans le dépôt **public** reste visible dans l'historique même effacé : ne compte que sur le remplacement.

---

## Rappels de sécurité

- **Jamais** de mot de passe, de clé ni d'adresse de base de données dans une conversation avec Claude, dans un ticket, dans une PR ou dans un fichier du dépôt. Claude n'en a jamais besoin : il te dit où cliquer, tu colles toi-même.
- Le dépôt est **public jusqu'au 1er novembre** : tout y est lisible. Les secrets restent chez Vercel, Neon, PowerSync et Brevo, et dans ton gestionnaire de mots de passe.
- Le terminal de l'étape 2 ne garde pas l'adresse de la base (saisie cachée, codespace supprimé ensuite).
- Le secret `DATABASE_URL_PRODUCTION` (étape 2 bis) est un secret de l'environnement `production`, réservé à `main` : il n'est donné qu'aux tâches qui tournent sur `main`, dans cet environnement (le workflow **Migrations de production**, lancé après une CI verte de `main` ou à la main) ; jamais à une autre branche, à une PR ni à une copie (fork) du dépôt. GitHub masque sa valeur dans les journaux, et `migrer` n'affiche en cas d'erreur ni l'adresse, ni l'hôte, ni l'utilisateur.
- Les secrets `POWERSYNC_ADMIN_TOKEN` et `POWERSYNC_INSTANCE_ID` (étape 3 bis) sont rangés de la même façon, dans l'environnement `production` : seul le workflow **Règles de synchro PowerSync** les reçoit, sur `main`. Le jeton donne la main sur tout ton compte PowerSync (toutes les instances) : ne le colle nulle part ailleurs, et révoque-le au moindre doute. Le script qui l'utilise ne l'affiche jamais, et GitHub le masque dans les journaux.
- La **clé privée des sauvegardes** (étape 10) ouvre toutes les copies de la base. Elle reste chez toi, à deux endroits : jamais dans GitHub, dans une conversation ni dans un courriel. Si elle a fuité : suis « contient une clé PRIVÉE » dans « Que faire si… ». L'environnement GitHub `sauvegarde` est réservé à `main` ; son adresse de base, celle de `sauvegarde_lecture`, ne peut que lire. `SAUVEGARDE_S3_CLE_ID` et `SAUVEGARDE_S3_CLE_SECRETE` n'ouvrent que l'espace des sauvegardes, où tout est chiffré ; en cas de fuite, supprime la clé chez Scaleway et crée-en une autre.
- La clé `JWT_CLES_PRIVEES` signe les connexions : qui la possède peut se faire passer pour n'importe qui. Elle ne sort que de ton terminal vers Vercel.
- L'utilisateur `powersync_role` ne peut que **lire** la base. S'il fuite, change son mot de passe dans Neon et dans PowerSync.
- Le compte `agent_lecture` (étape 9) ne peut que **lire** la base, sans les codes de connexion ni les jetons. S'il fuite, change son mot de passe (étape 9) ou coupe-le (`PASSWORD NULL`).
- L'adresse `https://<appli>/api/.well-known/jwks.json` est publique par nature : elle ne contient que la partie publique des clés.
- Après le 1er novembre, ce guide reste valable : on pourra rendre le dépôt privé sans rien changer à ce qui est en ligne (Vercel garde son accès).
