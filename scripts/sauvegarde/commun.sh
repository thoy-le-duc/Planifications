# shellcheck shell=bash
# T123 : fonctions communes de sauvegarder.sh et restaurer.sh (à charger avec « source »).
# Compatible avec le bash 3.2 des Mac : Théophane peut restaurer depuis le sien.
#
# Rien ici n'affiche un réglage. Les erreurs de Postgres citent l'hôte, le compte et parfois une
# ligne de données : elles restent dans un fichier temporaire, seule leur cause est traduite.

# pg <outil> [arguments] : l'outil PostgreSQL de PG_BIN s'il est posé, sinon celui du PATH.
pg() {
  local outil="$1"
  shift
  if [ -n "${PG_BIN:-}" ]; then "$PG_BIN/$outil" "$@"; else "$outil" "$@"; fi
}

pg_present() {
  if [ -n "${PG_BIN:-}" ]; then [ -x "$PG_BIN/$1" ]; else command -v "$1" >/dev/null 2>&1; fi
}

# Arrête le script si un outil manque.
exiger_outils() {
  local outil
  command -v age >/dev/null 2>&1 || { echo "outil absent : age. Lancer bash scripts/sauvegarde/installer-outils.sh" >&2; return 1; }
  for outil in "$@"; do
    pg_present "$outil" || { echo "outil absent : $outil. Lancer bash scripts/sauvegarde/installer-outils.sh" >&2; return 1; }
  done
}

# cause_postgres <fichier d'erreurs> : la cause en français, sans adresse, hôte, compte ni donnée.
cause_postgres() {
  local erreurs="$1"
  if grep -qi 'server version mismatch' "$erreurs"; then
    echo "le serveur est plus récent que pg_dump : installer un client PostgreSQL de la même version (installer-outils.sh)"
  elif grep -qi 'unsupported version .* in file header' "$erreurs"; then
    echo "pg_restore est trop ancien pour cette copie : installer un client PostgreSQL plus récent (installer-outils.sh)"
  elif grep -qi 'unrecognized configuration parameter' "$erreurs"; then
    echo "le serveur de la base cible est plus ancien que la copie : prendre un serveur PostgreSQL 17 ou plus"
  elif grep -qi 'exceeded the .*quota' "$erreurs"; then
    echo "quota dépassé chez l'hébergeur de la base (voir sa console)"
  elif grep -Eqi 'password authentication failed|role ".*" does not exist|no password supplied|authentication failed' "$erreurs" && grep -qi 'connection to server' "$erreurs"; then
    echo "compte ou mot de passe refusé par la base"
  elif grep -Eqi 'could not translate host name|name or service not known|nodename nor servname' "$erreurs"; then
    echo "hôte de la base introuvable (adresse mal copiée ?)"
  elif grep -Eqi 'connection refused|timeout expired|timed out|could not connect|connection to server' "$erreurs"; then
    echo "connexion à la base impossible ou coupée"
  elif grep -qi 'invalid .*URI\|invalid connection option\|missing "="' "$erreurs"; then
    echo "adresse de la base mal écrite"
  elif grep -qi 'lock timeout\|could not obtain lock' "$erreurs"; then
    echo "une table est restée verrouillée trop longtemps (migration en cours ?) : relancer"
  elif grep -qi 'permission denied' "$erreurs"; then
    echo "droit manquant pour ce compte (il faut le propriétaire de la base, neondb_owner chez Neon)"
  elif grep -qi 'no space left' "$erreurs"; then
    echo "disque plein"
  else
    echo "cause non reconnue (détail non affiché : il pourrait contenir une adresse ou des données)"
  fi
}
