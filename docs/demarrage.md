# Démarrage d'une session de la boucle

Chaque session part de zéro : rien n'est gardé d'une session à l'autre, tout ce qui compte est dans le dépôt. Lis ce fichier, puis `CLAUDE.md`. Le détail est dans `docs/boucle.md`.

## Avant tout : une seule session à la fois

Demande de Théophane du 2026-12-26 (« avant de lancer une session, il faut vérifier qu'elle n'est pas lancée »). Vaut pour la boucle comme pour une session ouverte à la main.

1. **Première commande, avant tout travail : `scripts/verrou-session.sh prendre`.** Code 3 (« OCCUPÉ ») : une autre session travaille. **S'arrêter là** : aucun ticket, aucune branche, aucun agent, aucune fusion. La boucle fait seulement le contrôle des sauvegardes (point 5 ci-dessous) et prévient Théophane en une ligne ; une session ouverte par lui le lui dit et attend sa réponse.
2. La relancer **avant chaque ticket** : elle prolonge la réservation, qui expire après 6 h.
3. **En fin de session : `scripts/verrou-session.sh rendre`**, une fois les fusions terminées.
4. `forcer` : seulement si Théophane demande, dans la session en cours, de travailler en même temps qu'une autre. Jamais de sa propre initiative.

## Où trouver l'état

1. `docs/backlog/README.md` : **source de vérité** des statuts (« à faire », « en revue », « fait ») et de l'ordre de priorité.
2. Les 15 premières lignes de `docs/journal.md` : `head -15 docs/journal.md`.
3. Les questions ouvertes de `docs/questions.md` (sans « Réponse »).
4. Les PR ouvertes de la boucle (branches `ticket/…`, `boucle/…`). **Ne jamais toucher à la PR #75.**
5. **Sauvegardes** : les 7 derniers passages du workflow « Sauvegarde de production » (`gh api "repos/thoy-le-duc/Planifications/actions/workflows/sauvegarde-production.yml/runs?per_page=7" --jq '.workflow_runs[]|"\(.conclusion) \(.created_at)"'`). **Un seul rouge parmi les 7 (même suivi de verts), aucun passage, ou le dernier vieux de plus de 48 h : prévenir Théophane tout de suite**, avant tout ticket, et lui dire de télécharger la dernière bonne copie si le rouge dit « a trop baissé » : l'alerte peut s'éteindre sans que les données soient revenues. Vert ne suffit pas tant qu'il n'a pas posé les réglages : le passage écrit alors « AUCUNE SAUVEGARDE FAITE » (étape 10 de `docs/mise-en-ligne.md`).

## Règles de la session

- PR ouvertes d'abord (CI rouge, conflit, commentaire de Théophane), puis **3 tickets au plus**, dont **2 en parallèle au plus**, indépendants (ni dépendance ni fichier commun).
- **Pause du mardi 10 h au mercredi 10 h** (heure de Paris) : aucun nouveau ticket, on surveille et on fusionne seulement.
- **Budget** : avant tout nouveau ticket, la section « Budget » de `docs/boucle.md` (dernière jauge donnée par Théophane ; au-delà de 70 % avant mardi, aucun nouveau ticket).
- **Une seule session par ticket** : avant de prendre un ticket, `git fetch origin` et regarder les branches `ticket/<Txx>…`. Une branche **sans PR** dont le dernier commit date de **moins de 6 h**, ou qui pointe sur le même commit que `main`, appartient à une autre session en cours : prendre un autre ticket. Dès qu'il choisit un ticket, le chef pousse sa branche (`git push -u origin ticket/…`) avant de lancer les agents.
- **Méthode allégée** (décision de Théophane du 2026-12-18 : « on consomme un nombre de jetons inimaginable pour un résultat pas si convaincant ») :
  - **Chaque ticket change quelque chose que Théophane voit dans l'appli** (écran, 3D, donnée affichée), sauf correction de bug. Pas de ticket « moteur seul » : le cœur et son écran vont dans le même ticket, base et synchro comprises s'il le faut. Un ticket qui ne peut pas aboutir à l'écran se redécoupe avant de commencer, pas en cours de route.
  - **Ticket normal : un seul passage de relecture.** Le développeur corrige, sans contre-relecture.
  - **Ticket critique : une relecture, une contre-relecture des correctifs, et c'est tout.** Ce qui reste devient un ticket de suite, noté au journal.
  - **Fin de session : une capture** de ce qui a changé à l'écran, dans `docs/suivi/` et sur la page de suivi.
  - **Priorité : ce qui empêche Théophane d'utiliser l'appli chaque jour** (Q63), avant le reste du backlog.
- Backlog vide ou ticket flou : question dans `docs/questions.md` (branche + PR), puis arrêt.
- Une branche et une PR par ticket, jamais de push direct sur `main`, worktree dans `/home/user/wt-<ticket>`.

## Domaines critiques

Un ticket est **critique** s'il touche l'un de ces domaines (périmètre de fichiers ou critères du ticket) :

- **base** : `packages/db/` (schéma, migrations), requêtes SQL du serveur ;
- **synchro** : `packages/sync/`, `apps/api/src/sync/`, règles PowerSync (`powersync/`) ;
- **comptes** : authentification, jetons, sessions des comptes réels, workflows GitHub avec secrets ;
- **isolement entre fermes** : tout filtre ou contrôle par ferme, côté serveur ou règles de synchro ;
- **stock**.

Le critère (décision du 2026-12-18) : **le ticket peut-il perdre ou faire fuiter des données réelles ?** Sinon, il est normal, même s'il touche à la sécurité d'un service pas encore en marche (l'agent, tant qu'il n'est pas branché) ou à l'annulation à l'écran. En cas de doute, cette question tranche. Le README du backlog indique « critique » dans la fiche du ticket quand c'est connu.

## Choix des agents (mécanique)

Le chef d'équipe (la session) orchestre et **ne code pas**. Chaque sous-agent est lancé avec son type, jamais sans modèle déclaré.

| Ticket | Tests | Code | Relecture |
| --- | --- | --- | --- |
| Normal | dans `developpeur` (commit de tests rouges séparé) | `developpeur` | `relecteur` |
| Critique | `testeur` | `developpeur-critique` | `relecteur-critique` |

CI rouge : le chef **n'appelle jamais `mcp__github__get_job_logs`** lui-même ; il lance `lecteur-ci` avec l'identifiant du run, qui renvoie un résumé de 20 lignes au plus.

## Fusion

`scripts/attendre-fusion.sh <branche> <numero_pr>` (en arrière-plan) : il vérifie que la PR est ouverte, vise `main` et a la bonne tête, attend le job « CI verte » et fusionne en « merge ». Puis vérifier la CI de `main`. Conditions complètes : `docs/boucle.md`, « Fusion ».

## Fin de session (obligatoire)

1. Statuts à jour dans `docs/backlog/README.md`.
2. Trois lignes par ticket en tête de `docs/journal.md` (fait, décidé, bloquant).
3. `docs/suivi/etat.json` à jour, page de suivi régénérée et republiée (`docs/boucle.md`, point 8).
4. Nettoyage : `git worktree remove` de chaque `/home/user/wt-*`.
5. `scripts/verrou-session.sh rendre`, en tout dernier.

## Échéances

- **Dépôt public** : l'API GitHub le disait public le 22 décembre 2026, alors que Théophane avait décidé de le rendre privé le 2026-12-17. **Ne pas lui demander de le faire avec l'offre GitHub gratuite** : d'après la documentation de GitHub, les secrets d'environnement (migrations, synchro, sauvegardes) y sont désactivés sur un dépôt privé, et les minutes de CI y sont comptées (environ 47 minutes par passage, pour 2 000 à 3 000 incluses par mois). Le code, l'historique et les journaux des workflows sont donc lisibles par tous. La règle reste : aucune valeur de jeton, de clé, de mot de passe ni de variable sensible dans un fichier, un commit, une PR ou un ticket : seulement leur nom et ce qu'il faut faire. Théophane saisit lui-même les secrets.
