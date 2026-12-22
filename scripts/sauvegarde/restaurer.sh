#!/usr/bin/env bash
# T123 : restaure une sauvegarde dans une base VIDE.
#   DATABASE_URL_RESTAURATION=… bash scripts/sauvegarde/restaurer.sh <fichier.dump.age> <fichier-cle-privee>
#
# - La cible vient de DATABASE_URL_RESTAURATION seule : jamais de DATABASE_URL ni de
#   DATABASE_URL_PRODUCTION. Une base qui contient déjà une table est refusée.
# - Le fichier est déchiffré en entier avant toute écriture : age refuse une copie abîmée, tronquée
#   ou modifiée. Tables et données passent en une transaction : tout, ou rien.
# - Rôles : une copie de base ne contient pas les comptes du serveur. Les trois du guide
#   (agent_lecture, powersync_role, sauvegarde_lecture), s'ils manquent, sont créés SANS connexion ni
#   mot de passe : la restauration aboutit sur un serveur neuf et personne n'entre tant que Théophane
#   n'a pas reposé leurs mots de passe (docs/mise-en-ligne.md, étape 10). Un rôle existant n'est pas modifié. Tout
#   autre rôle absent arrête le script, avant toute écriture, en le nommant : on ne crée pas un
#   compte que l'on ne connaît pas.
# - Droits repris à part, car ils dépendent du serveur : les droits par défaut (tables à venir) sont
#   posés au nom du compte qui restaure ; ceux des fonctions de Postgres (pg_catalog) sont tentés,
#   et le script dit s'ils ne sont pas passés (compte non superutilisateur, comme chez Neon).
#
# Aucune adresse ni clé affichée. La copie en clair reste dans un dossier temporaire, effacé à la fin.
set -euo pipefail
set +x
umask 077

ici="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/sauvegarde/commun.sh
source "$ici/commun.sh"

crees=""
rouvrir="Comptes fermés, à rouvrir avec un nouveau mot de passe (docs/mise-en-ligne.md, étape 10, « Si la vraie base est perdue ») :"
roles_restants() {
  [ -z "$crees" ] || echo "Rôles créés par cet essai, qui restent sur le serveur, sans connexion ni mot de passe :$crees. Les laisser : la relance s'en servira." >&2
}
abandonner() {
  echo "RESTAURATION NON FAITE : $1" >&2
  roles_restants
  exit 1
}
incomplete() {
  echo "RESTAURATION INCOMPLÈTE : données restaurées, mais $1. Recommencer dans une base neuve" >&2
  roles_restants
  exit 1
}

if [ $# -ne 2 ]; then
  echo "usage : bash scripts/sauvegarde/restaurer.sh <fichier.dump.age> <fichier-cle-privee>" >&2
  exit 2
fi
fichier="$1"
cle_privee="$2"
cible="${DATABASE_URL_RESTAURATION:-}"
unset DATABASE_URL DATABASE_URL_PRODUCTION DATABASE_URL_RESTAURATION

[ -n "$cible" ] || abandonner "DATABASE_URL_RESTAURATION absente (l'adresse d'une base VIDE, jamais celle de la production)"
lire_adresse "$cible" || abandonner "DATABASE_URL_RESTAURATION mal formée : postgresql://compte:motdepasse@hôte/base attendu, caractères spéciaux du mot de passe codés (%40 pour @)"
cible="$adresse_base"
[ -f "$fichier" ] || abandonner "fichier de sauvegarde introuvable"
[ -f "$cle_privee" ] || abandonner "fichier de la clé privée introuvable"
exiger_outils pg_restore psql || abandonner "outils manquants"

dossier="$(mktemp -d "${TMPDIR:-/tmp}/planif-restauration.XXXXXX")"
trap 'rm -rf "$dossier"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
erreurs="$dossier/erreurs"
export PGCONNECT_TIMEOUT=30

requete() { # psql sans fichier de réglages personnel, arrêt à la première erreur
  pg psql --no-psqlrc --no-password --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 "$@" --dbname="$cible" 2>"$erreurs"
}

# ── La cible doit être vide.
nombre="$(requete --command="
  SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE c.relkind IN ('r', 'p', 'f', 'v', 'm', 'S')
     AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
     AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')")" ||
  abandonner "base cible inaccessible, $(cause_postgres "$erreurs")"
[ "$nombre" = 0 ] || abandonner "la base cible n'est pas vide : rien n'a été modifié. Créer une base neuve et recommencer"

# ── Déchiffrement complet et contrôle, avant toute écriture.
copie="$dossier/copie.dump"
age --decrypt --identity "$cle_privee" --output "$copie" "$fichier" 2>/dev/null ||
  abandonner "déchiffrement refusé : mauvaise clé privée, ou fichier abîmé, incomplet ou modifié. La base cible est intacte"
pg pg_restore --list "$copie" >"$dossier/sommaire" 2>"$erreurs" ||
  abandonner "copie illisible, $(cause_postgres "$erreurs")"

# ── Comptage : recompté, et comparé au fichier voisin s'il est là. Jamais bloquant : la copie, elle, est
# intacte (age l'a vérifié), et un petit fichier abîmé ne doit pas empêcher de sauver la ferme.
lignes="$(compter_lignes "$copie")" || abandonner "copie illisible"
if [ ! -f "$fichier.lignes" ]; then
  constat="Copie sans comptage à côté d'elle ($(basename "$fichier").lignes). Trouvé : $lignes. À comparer avec ce qu'on attend."
elif ! annonce="$(lire_comptage "$fichier.lignes")"; then
  constat="ATTENTION : comptage illisible, ignoré. Trouvé dans la copie : $lignes. À comparer avec ce qu'on attend."
elif [ "$annonce" != "$lignes" ]; then
  constat="ATTENTION : le comptage rangé à côté ne correspond pas à la copie (annoncé : $annonce ; trouvé : $lignes). Mauvais fichier, ou quelqu'un l'a modifié pour cacher une perte : prévenir Claude, et regarder aussi une copie plus ancienne."
else
  constat="Comptage conforme à celui de la sauvegarde : $lignes."
fi

# ── Tri du sommaire : le gros de la copie, les droits par défaut, les droits des fonctions système.
entree='^[0-9]+; [0-9]+ [0-9]+ '
grep -E "${entree}DEFAULT ACL " "$dossier/sommaire" >"$dossier/defaut.liste" || true
grep -E "${entree}ACL (pg_catalog|information_schema) " "$dossier/sommaire" >"$dossier/systeme.liste" || true
grep -Ev "${entree}(DEFAULT ACL|ACL (pg_catalog|information_schema)) " "$dossier/sommaire" >"$dossier/principal.liste" || true
grep -E "${entree}ACL " "$dossier/principal.liste" >"$dossier/droits.liste" || true
grep -Eq "${entree}TABLE " "$dossier/principal.liste" || abandonner "la copie ne contient aucune table"

en_sql() { # <nom> : les entrées de <nom>.liste écrites en SQL dans <nom>.sql
  : >"$dossier/$1.sql"
  [ ! -s "$dossier/$1.liste" ] ||
    pg pg_restore --no-owner --use-list="$dossier/$1.liste" --file="$dossier/$1.sql" "$copie" 2>"$erreurs" ||
    abandonner "copie illisible, $(cause_postgres "$erreurs")"
}
en_sql defaut
en_sql systeme
en_sql droits

# Droits par défaut : seuls ceux des comptes du guide, au nom du compte qui restaure. Ceux que
# l'hébergeur pose pour lui (cloud_admin chez Neon) seraient refusés, et ne servent pas à l'appli.
sed -nE 's/^ALTER DEFAULT PRIVILEGES FOR ROLE ("([^"]|"")+"|[^ ]+) (.* TO (agent_lecture|powersync_role|sauvegarde_lecture);)$/ALTER DEFAULT PRIVILEGES \3/p' \
  "$dossier/defaut.sql" >"$dossier/defaut-appli.sql"

# ── Rôles cités par la copie et absents du serveur.
{
  sed -nE 's/^(GRANT .* TO|REVOKE .* FROM) ("([^"]|"")+"|[^" ;]+)( WITH GRANT OPTION)?;$/\2/p' "$dossier/droits.sql"
  sed -nE 's/.* TO (agent_lecture|powersync_role|sauvegarde_lecture)( WITH GRANT OPTION)?;$/\1/p' "$dossier/systeme.sql" "$dossier/defaut-appli.sql"
} | grep -vx PUBLIC | sort -u >"$dossier/roles" || true
a_creer=""
fermes=""
inconnus=""
while IFS= read -r role; do
  nom_sql="$(printf '%s' "$role" | sed "s/'/''/g")"
  etat="$(requete --command="SELECT coalesce((SELECT rolcanlogin::text FROM pg_roles WHERE oid = to_regrole('$nom_sql')), 'absent')" </dev/null)" ||
    abandonner "lecture des rôles impossible, $(cause_postgres "$erreurs")"
  case "$role:$etat" in
    agent_lecture:absent | powersync_role:absent | sauvegarde_lecture:absent) a_creer="$a_creer $role" ;;
    agent_lecture:false | powersync_role:false | sauvegarde_lecture:false) fermes="$fermes $role" ;;
    *:absent) inconnus="$inconnus $role" ;;
  esac
done <"$dossier/roles"
[ -z "$inconnus" ] || abandonner "rôles cités par la copie et absents de ce serveur :$inconnus. Rien n'a été modifié. Les créer (CREATE ROLE … NOLOGIN;) si on les reconnaît, puis recommencer"

for role in $a_creer; do
  reglages=""
  # Mêmes réglages que les migrations 0050 et 0051, notées comme déjà passées dans la copie.
  [ "$role" != agent_lecture ] || reglages="
    ALTER ROLE agent_lecture CONNECTION LIMIT 3;
    ALTER ROLE agent_lecture SET default_transaction_read_only = on;
    ALTER ROLE agent_lecture SET statement_timeout = '10s';
    ALTER ROLE agent_lecture SET idle_in_transaction_session_timeout = '30s';
    ALTER ROLE agent_lecture SET idle_session_timeout = '10min';"
  [ "$role" != sauvegarde_lecture ] || reglages="
    ALTER ROLE sauvegarde_lecture SET default_transaction_read_only = on;"
  requete --single-transaction --command="
    CREATE ROLE $role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;$reglages" ||
    abandonner "création du rôle $role impossible, $(cause_postgres "$erreurs")"
  crees="$crees $role"
done

# ── Restauration, en une transaction.
if ! pg pg_restore --no-password --no-owner --exit-on-error --single-transaction \
  --use-list="$dossier/principal.liste" --dbname="$cible" "$copie" >/dev/null 2>"$erreurs"; then
  abandonner "$(cause_postgres "$erreurs"). La base cible est restée vide"
fi
requete --single-transaction --file="$dossier/defaut-appli.sql" >/dev/null ||
  incomplete "droits par défaut non posés, $(cause_postgres "$erreurs")"

refus=0
if [ -s "$dossier/systeme.sql" ]; then
  requete --set=ON_ERROR_STOP=0 --file="$dossier/systeme.sql" >/dev/null ||
    incomplete "droits des fonctions de Postgres non tentés, $(cause_postgres "$erreurs")"
  refus="$(grep -Ec '(ERROR|WARNING|ERREUR|ATTENTION):' "$erreurs" || true)"
fi

echo "Restauration terminée : $(grep -Ec "${entree}TABLE DATA " "$dossier/principal.liste" || true) tables."
echo "$constat"
[ -z "$crees" ] || echo "Rôles créés sans connexion ni mot de passe :$crees."
[ -z "$crees$fermes" ] || echo "$rouvrir$crees$fermes."
if [ "$refus" -gt 0 ]; then
  echo "Droits de fonctions de Postgres non repris par ce serveur : $refus. Données non concernées. Faire la vérification de l'étape 9 du guide avant de rouvrir la synchro et l'agent."
fi
