# T123 : contrat des tests (noms et comportements attendus)

Tests : `packages/db/src/sauvegarde-effacement.test.ts`, `sauvegarde-production.test.ts`,
`sauvegarde.integration.test.ts` (aides dans `packages/db/src/test/sauvegarde.ts`).

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `scripts/sauvegarde/sauvegarder.sh` | La sauvegarde d'une nuit, de bout en bout |
| `scripts/sauvegarde/restaurer.sh <fichier.dump.age> <fichier-cle-privee>` | Restaure dans la base vide `DATABASE_URL_RESTAURATION` |
| `scripts/sauvegarde/effacement.ts` | `export function sauvegardesAEffacer(noms: readonly string[], maintenant: Date): string[]` |
| `scripts/sauvegarde/installer-outils.sh` | Installe `age` et le client PostgreSQL (17 au moins), en CI et dans le workflow |
| `.github/workflows/sauvegarde-production.yml` | « Sauvegarde de production » : `schedule` (un cron quotidien) et `workflow_dispatch` seuls |

`ci.yml` : le job de `pnpm test` lance `bash scripts/sauvegarde/installer-outils.sh` avant
(liste figée de `ci-parallele.test.ts` mise à jour d'autant).

## Outils

- Chiffrement : `age` à clé publique (`age1…`), trouvé dans le `PATH`.
- `pg_dump`, `pg_restore`, `psql` : pris dans le dossier `PG_BIN` s'il est posé et non vide, sinon
  dans le `PATH`. `pg_dump` doit être au moins de la version du serveur.
- Fichiers temporaires : sous `TMPDIR` seulement (`mktemp`), effacés à la sortie, réussie ou non.

## Réglages de `sauvegarder.sh` (variables d'environnement)

`DATABASE_URL_PRODUCTION`, `SAUVEGARDE_CLE_PUBLIQUE`, `SAUVEGARDE_S3_ADRESSE`,
`SAUVEGARDE_S3_REGION`, `SAUVEGARDE_S3_ESPACE`, `SAUVEGARDE_S3_CLE_ID`,
`SAUVEGARDE_S3_CLE_SECRETE`.

- Dans GitHub : environnement `sauvegarde`, réservé à `main`, sans approbation (celle de `production`
  bloquerait chaque nuit). Secrets : l'adresse de la base, `SAUVEGARDE_CLE_PUBLIQUE` et les deux clés S3 ;
  le reste en variables. La clé publique est un secret car GitHub n'efface pas les variables des
  journaux : une clé privée collée là par erreur serait publique.
- Les six `SAUVEGARDE_*` absents ou vides : sortie 0, message contenant « AUCUNE SAUVEGARDE FAITE ».
- Une partie seulement, ou `DATABASE_URL_PRODUCTION` absente : sortie non nulle, le nom de ce qui
  manque est écrit, et « AUCUNE SAUVEGARDE FAITE ». Aucune valeur affichée.
- Jamais de repli sur `DATABASE_URL`.
- `SAUVEGARDE_S3_ADRESSE` : `https://…` ; `http://` admis pour `127.0.0.1` et `localhost` seuls.

## S3

Adresse par chemin (`<ADRESSE>/<ESPACE>/<nom>`), requêtes signées AWS SigV4 (le faux serveur des
tests vérifie la signature) : `PUT` en une fois, `HEAD` (taille), `GET ?list-type=2`, `DELETE`.
Tout client convient (`curl --aws-sigv4`, `aws`, Node) s'il passe par ces requêtes et fonctionne
sur une machine sans lui s'il est installé par `installer-outils.sh`.

## Fichiers rangés

- Nom : `planif-AAAAMMJJTHHMMSSZ.dump.age` (UTC), à la racine de l'espace.
- Contenu : `pg_dump` au format personnalisé, chiffré par `age` : un fichier `age` ordinaire, lisible par l'outil standard.
- À côté, `<copie>.lignes` : le comptage (ci-dessous). Rien d'autre n'est envoyé.
- Taille relue différente de la taille envoyée : sortie non nulle, l'objet qui vient d'être envoyé
  est effacé (il compterait sinon parmi les 7 dernières réussies), rien d'autre.
- Base sans aucune ferme (lue dans la copie) : échec, rien n'est envoyé ni effacé.
- Base sans aucune table : c'est une copie vide (mauvaise adresse ?), échec, rien n'est envoyé.

## Effacement

Un fichier est effacé s'il porte un nom de sauvegarde (date valide), a PLUS de 30 jours
(30 jours pile : gardé) et n'est pas parmi les 7 plus récents. Résultat trié du plus ancien au plus
récent. `maintenant` invalide : erreur. Le script n'efface qu'après l'envoi et la vérification de
taille réussis ; liste ou effacement refusé : sortie non nulle.

## Copie qui a fondu (T123, T123b)

Comparée au maximum des bonnes copies des 30 jours qui finissent à la dernière bonne copie (et non à
aujourd'hui : une alerte ignorée ne s'éteint pas avec le temps). Suspecte si :

- elle pèse moins de la moitié de la plus lourde ;
- `ferme` ou `evenement` a perdu une ligne (l'appli marque « supprimé » sans effacer, et le journal est en
  ajout seul) ;
- `serie` ou `emplacement` a perdu plus d'un quart ET au moins 10 lignes, ou tombe à zéro depuis 5 au moins.

Elle est alors gardée, sortie non nulle, rien n'est effacé, les nuits suivantes aussi (elle ne sert pas de
référence). Copie sans comptage : seul le poids est comparé.
Le message nomme la table et le pourcentage de baisse, jamais les nombres (journaux publics). Reprise : les nombres reviennent, ou un
fichier témoin `planif-baisse-voulue-AAAAMMJJ`, avec ou sans extension (même `.txt.txt`), posé à la main dans l'espace, dit que les copies d'avant
ce jour (UTC) ne servent plus de référence. Témoin daté du futur ou mal daté : ignoré.

Comptage : le fichier voisin `<copie>.lignes` contient une ligne de texte en clair,
`planif-lignes 1 ferme=N serie=N evenement=N emplacement=N`. Toutes les lignes comptent, y compris celles
marquées supprimées.

- Envoyé après la copie vérifiée, puis relu à l'identique ; raté : sortie non nulle, la copie reste, rien n'est effacé.
- Absent ou illisible : ignoré par la sauvegarde (signalé s'il est illisible), qui garde pour référence les
  derniers comptages connus.
- Effacé juste après sa copie. Orphelin (copie disparue) : jamais compté comme une sauvegarde ni comme une
  référence, effacé passé 30 jours.
- Restauration : recompte et compare. Conforme, différent, absent ou illisible : elle le dit, sans jamais
  s'arrêter pour cela, car la copie elle-même a été vérifiée par `age`.

Ce que ces règles ne voient PAS :

- des lignes changées, vidées ou marquées supprimées en masse (leur nombre ne bouge pas) ;
- une perte dans une autre table, si le poids reste au-dessus de la moitié ;
- une perte de `serie` ou `emplacement` sous le seuil, une érosion lente (moins d'un quart par mois), et une
  petite ferme noyée parmi de grosses : les nombres couvrent toutes les fermes ensemble ;
- une perte compensée par autant de lignes nouvelles entre deux nuits ;
- une perte ignorée puis masquée : si la table regrossit (données ressaisies), l'alerte s'éteint, le ménage
  reprend et les copies d'avant la perte partent. Dès une alerte, télécharger la dernière bonne copie (guide) ;
- un comptage falsifié : abaisser les anciens nombres peut faire passer une perte au vert. Il faut pour cela
  l'accès en écriture au stockage ; seule la restauration de cette copie le voit. Et qui a la clé publique et l'accès au
  stockage peut fabriquer une copie entière, `age` ne signe pas.

## Mot de passe de la base

L'adresse est une URL ; son mot de passe est retiré, décodé et transmis par `PGPASSWORD` au seul outil
PostgreSQL. Jamais en argument. Mot de passe dans un paramètre de l'URL : refusé.

## Restauration

- `DATABASE_URL_RESTAURATION` seule désigne la cible (jamais `DATABASE_URL_PRODUCTION` ni
  `DATABASE_URL`) ; absente : échec.
- Cible non vide (au moins une table hors schémas système) : refus, rien n'est modifié.
- Fichier altéré, tronqué, non chiffré ou mauvaise clé : échec, cible laissée vide.

## Rôles (décision du chef, `packages/db/src/sauvegarde-serveur-neuf.integration.test.ts`)

`pg_dump` n'emporte pas les rôles du serveur.

- `agent_lecture`, `powersync_role` et `sauvegarde_lecture`, cités par la copie et absents du serveur : créés sans connexion
  ni mot de passe, `agent_lecture` avec les réglages des migrations 0050 et 0051. Existants : inchangés.
- Après un échec, le message nomme les rôles créés, qui restent ; après une réussite, tous ceux à rouvrir.
- Tout autre rôle absent : arrêt avant toute écriture, le rôle est nommé.
- Droits par défaut : ceux de ces trois rôles, posés au nom du compte qui restaure ; ceux de
  l'hébergeur (`cloud_admin` chez Neon) sont laissés de côté, `pg_restore` ne pourrait pas les rejouer.
- Droits des fonctions de `pg_catalog` : tentés, et le script dit combien ne sont pas passés.
