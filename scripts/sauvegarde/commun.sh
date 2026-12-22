# shellcheck shell=bash
# T123 : fonctions communes de sauvegarder.sh et restaurer.sh (à charger avec « source »).
# Compatible avec le bash 3.2 des Mac : Théophane peut restaurer depuis le sien.
#
# Rien ici n'affiche un réglage. Les erreurs de Postgres citent l'hôte, le compte et parfois une
# ligne de données : elles restent dans un fichier temporaire, seule leur cause est traduite.

# lire_adresse <URL Postgres> : pose $adresse_base (sans mot de passe) et $mot_de_passe (décodé).
# Une ligne de commande se lit par tous les programmes de la machine (« ps ») : le mot de passe n'y
# passe jamais. Échec si l'adresse n'est pas une URL, ou porte un mot de passe ailleurs.
# shellcheck disable=SC2034 # lue par les deux scripts qui chargent ce fichier
adresse_base=""
mot_de_passe=""
lire_adresse() {
  local LC_ALL=C forme='^(postgres(ql)?://[^:@/?#[:space:]]+)(:([^@/[:space:]]*))?@([^@[:space:]]+)$'
  [[ $1 =~ $forme ]] || return 1
  local compte="${BASH_REMATCH[1]}" code="${BASH_REMATCH[4]}" suite="${BASH_REMATCH[5]}"
  local cache='[?&](password|passfile|sslpassword)=' faux_code='%([^0-9A-Fa-f]|.[^0-9A-Fa-f]|.?$)'
  if [[ $suite =~ $cache ]] || [[ $code =~ $faux_code ]]; then return 1; fi
  code="${code//\\/\\\\}"
  printf -v mot_de_passe '%b' "${code//%/\\x}"
  adresse_base="$compte@$suite"
}

# pg <outil> [arguments] : l'outil PostgreSQL de PG_BIN s'il est posé, sinon celui du PATH. Lui seul
# reçoit le mot de passe, par son environnement (PGPASSWORD) : aucun fichier à effacer.
pg() {
  local outil="$1"
  shift
  [ -z "${PG_BIN:-}" ] || outil="$PG_BIN/$outil"
  if [ -n "$mot_de_passe" ]; then PGPASSWORD="$mot_de_passe" "$outil" "$@"; else "$outil" "$@"; fi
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
    local version
    version="$(sed -nE 's/.*server version: ([0-9.]+).*/\1/p' "$erreurs" | head -n 1)"
    echo "la base est passée à PostgreSQL ${version:-plus récent}, que l'outil de copie ne sait pas lire : demander à Claude de relever PG_VERSION dans scripts/sauvegarde/installer-outils.sh"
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

# ── Comptage (T123b). Quatre tables, lues dans la copie elle-même.
# compter_lignes <copie en clair> : « ferme=1 serie=2 evenement=3 emplacement=4 ».
compter_lignes() {
  pg pg_restore --data-only --schema=public --table=ferme --table=serie --table=evenement --table=emplacement --file=- "$1" 2>/dev/null |
    awk '
      dans != "" && /^\\\.$/ { dans = ""; next }
      dans != "" { n[dans]++; next }
      /^COPY public\.(ferme|serie|evenement|emplacement) / { dans = $2; sub(/^public\./, "", dans) }
      END { printf "ferme=%d serie=%d evenement=%d emplacement=%d", n["ferme"], n["serie"], n["evenement"], n["emplacement"] }'
}

# Pied de fichier : 128 octets en clair après la partie chiffrée, des nombres et rien d'autre. La
# sauvegarde de la nuit n'a pas la clé privée : c'est le seul moyen pour elle de relire les anciens
# comptages. Il n'est pas signé, mais la restauration recompte et refuse s'il ne dit pas la vérité.
TAILLE_PIED=128
ecrire_pied() { printf '\n%-126s\n' "planif-lignes 1 $1"; }

# lire_pied <fichier> <brouillon> : le comptage, ou échec si le fichier n'en porte pas (copie d'avant
# T123b). Lecture stricte : les 128 octets doivent être exactement ceux qu'écrirait ecrire_pied.
lire_pied() {
  local lignes
  tail -c "$TAILLE_PIED" "$1" >"$2"
  lignes="$(LC_ALL=C sed -nE 's/^planif-lignes 1 (ferme=[0-9]{1,10} serie=[0-9]{1,10} evenement=[0-9]{1,10} emplacement=[0-9]{1,10}) *$/\1/p' "$2" 2>/dev/null)" || return 1
  [ -n "$lignes" ] || return 1
  ecrire_pied "$lignes" | cmp -s - "$2" || return 1
  printf '%s' "$lignes"
}
