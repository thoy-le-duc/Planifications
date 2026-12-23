#!/usr/bin/env bash
# T123 : la sauvegarde d'une nuit, lancée par .github/workflows/sauvegarde-production.yml.
#   pg_dump (lecture seule) → contrôle → chiffrement age → envoi S3 → taille relue → ménage.
#
# - Réglages (noms et règles) : scripts/sauvegarde/CONTRAT.md. Pas à pas : docs/mise-en-ligne.md,
#   étape 10. Les six SAUVEGARDE_* absents : arrêt propre, « AUCUNE SAUVEGARDE FAITE ».
# - Jamais de repli sur DATABASE_URL (en CI, c'est la base jetable des tests).
# - La copie en clair n'existe que dans un dossier temporaire de cette machine, effacé à la sortie.
# - Le ménage (30 jours, jamais les 7 dernières : effacement.ts) ne vient qu'après une copie
#   envoyée, relue à la bonne taille, qui contient une ferme et n'a pas fondu (poids, nombre de lignes).
# - Aucune valeur de réglage n'est affichée : journaux publics. Ni traçage du shell, ni message brut
#   de Postgres (il cite l'hôte et le compte), d'age ou du stockage.
set -euo pipefail
set +x
umask 077

ici="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/sauvegarde/commun.sh
source "$ici/commun.sh"

base="${DATABASE_URL_PRODUCTION:-}"
cle_publique="${SAUVEGARDE_CLE_PUBLIQUE:-}"
adresse="${SAUVEGARDE_S3_ADRESSE:-}"
region="${SAUVEGARDE_S3_REGION:-}"
espace="${SAUVEGARDE_S3_ESPACE:-}"
cle_id="${SAUVEGARDE_S3_CLE_ID:-}"
cle_secrete="${SAUVEGARDE_S3_CLE_SECRETE:-}"
# Les programmes lancés plus bas n'héritent d'aucun réglage.
unset DATABASE_URL DATABASE_URL_PRODUCTION SAUVEGARDE_CLE_PUBLIQUE SAUVEGARDE_S3_ADRESSE \
  SAUVEGARDE_S3_REGION SAUVEGARDE_S3_ESPACE SAUVEGARDE_S3_CLE_ID SAUVEGARDE_S3_CLE_SECRETE

# Échec avant l'envoi : rien n'a été rangé.
abandonner() {
  echo "::error::AUCUNE SAUVEGARDE FAITE : $1" >&2
  exit 1
}

if [ -z "$cle_publique$adresse$region$espace$cle_id$cle_secrete" ]; then
  echo "::warning::AUCUNE SAUVEGARDE FAITE : réglages SAUVEGARDE_* absents, voir docs/mise-en-ligne.md (étape 10)"
  exit 0
fi

manquants=""
[ -n "$base" ] || manquants="$manquants DATABASE_URL_PRODUCTION"
[ -n "$cle_publique" ] || manquants="$manquants SAUVEGARDE_CLE_PUBLIQUE"
[ -n "$adresse" ] || manquants="$manquants SAUVEGARDE_S3_ADRESSE"
[ -n "$region" ] || manquants="$manquants SAUVEGARDE_S3_REGION"
[ -n "$espace" ] || manquants="$manquants SAUVEGARDE_S3_ESPACE"
[ -n "$cle_id" ] || manquants="$manquants SAUVEGARDE_S3_CLE_ID"
[ -n "$cle_secrete" ] || manquants="$manquants SAUVEGARDE_S3_CLE_SECRETE"
[ -z "$manquants" ] || abandonner "réglages manquants :$manquants. Voir docs/mise-en-ligne.md (étape 10)"

# Réglages mal formés : refusés en les nommant, sans jamais les afficher.
bien_forme() { # <valeur> <expression>
  local LC_ALL=C
  [[ $1 =~ $2 ]]
}
lire_adresse "$base" || abandonner "DATABASE_URL_PRODUCTION mal formée : postgresql://compte:motdepasse@hôte/base attendu, caractères spéciaux du mot de passe codés (%40 pour @)"
base=""
adresse="${adresse%/}"
bien_forme "$adresse" '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' ||
  bien_forme "$adresse" '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?$' ||
  abandonner "SAUVEGARDE_S3_ADRESSE mal formée : https:// suivi du nom du serveur, sans rien après"
bien_forme "$region" '^[A-Za-z0-9-]+$' || abandonner "SAUVEGARDE_S3_REGION mal formée (lettres, chiffres, tirets)"
bien_forme "$espace" '^[a-z0-9][a-z0-9.-]+[a-z0-9]$' || abandonner "SAUVEGARDE_S3_ESPACE mal formée (minuscules, chiffres, tirets)"
bien_forme "$cle_id" '^[A-Za-z0-9_-]+$' || abandonner "SAUVEGARDE_S3_CLE_ID mal formée (espace ou retour à la ligne en trop ?)"
bien_forme "$cle_secrete" '^[A-Za-z0-9+/=_-]+$' || abandonner "SAUVEGARDE_S3_CLE_SECRETE mal formée (espace ou retour à la ligne en trop ?)"
if bien_forme "$cle_publique" '[Aa][Gg][Ee]-[Ss][Ee][Cc][Rr][Ee][Tt]'; then
  abandonner "SAUVEGARDE_CLE_PUBLIQUE contient une clé PRIVÉE. Elle est à considérer comme perdue : la retirer, créer une nouvelle paire de clés, puis poser la nouvelle clé publique (age1…)"
fi
bien_forme "$cle_publique" '^age1[a-z0-9]+$' || abandonner "SAUVEGARDE_CLE_PUBLIQUE mal formée : une seule ligne qui commence par age1"

exiger_outils pg_dump pg_restore || abandonner "outils manquants"
for outil in curl node; do
  command -v "$outil" >/dev/null 2>&1 || abandonner "outil absent : $outil"
done

dossier="$(mktemp -d "${TMPDIR:-/tmp}/planif-sauvegarde.XXXXXX")"
trap 'rm -rf "$dossier"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# La clé d'abord : inutile de lire la base si l'on ne peut pas chiffrer. Par fichier, pas en argument.
printf '%s\n' "$cle_publique" >"$dossier/destinataire"
age --encrypt --recipients-file "$dossier/destinataire" --output "$dossier/essai.age" </dev/null 2>/dev/null ||
  abandonner "SAUVEGARDE_CLE_PUBLIQUE refusée par age (clé incomplète ou mal copiée)"

# ── Copie. pg_dump travaille dans une seule transaction en lecture seule : copie cohérente, rien
# d'écrit. Une table verrouillée (migration en cours) : échec au bout d'une minute, pas d'attente.
nom="planif-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
clair="$dossier/copie.dump"
chiffre="$dossier/$nom"
export PGCONNECT_TIMEOUT=30
if ! pg pg_dump --format=custom --no-password --lock-wait-timeout=60000 --file="$clair" --dbname="$adresse_base" >/dev/null 2>"$dossier/pg_dump.err"; then
  abandonner "copie de la base en échec, $(cause_postgres "$dossier/pg_dump.err")"
fi
if [ ! -s "$clair" ] || ! pg pg_restore --list "$clair" >"$dossier/sommaire" 2>/dev/null; then
  abandonner "la copie est vide ou illisible"
fi
tables="$(grep -c ' TABLE DATA ' "$dossier/sommaire" || true)"
[ "$tables" -gt 0 ] || abandonner "la copie ne contient aucune table (DATABASE_URL_PRODUCTION désigne-t-elle la bonne base ?)"
# Des tables sans aucune ferme : base neuve ou vidée. Compté dans la copie elle-même.
lignes="$(compter_lignes "$clair")" || abandonner "la copie est illisible"
bien_forme "$lignes" '^ferme=[1-9]' || abandonner "la base ne contient aucune ferme : elle a été vidée, ou DATABASE_URL_PRODUCTION désigne une autre base. Les anciennes sauvegardes sont intactes ; prévenir Claude avant toute autre action"

# ── Chiffrement. Seul ce fichier quitte la machine.
age --encrypt --recipients-file "$dossier/destinataire" --output "$chiffre" "$clair" 2>/dev/null || abandonner "chiffrement en échec"
rm -f "$clair"
taille="$(wc -c <"$chiffre" | tr -d ' ')"
[ "$taille" -gt 0 ] || abandonner "le fichier chiffré est vide"

# ── Stockage. s3 <chemin> [options de curl] : requête signée (SigV4) ; écrit dans $statut ce que
# demande --write-out. Les clés passent par l'entrée standard, pas par la ligne de commande.
statut=""
s3() {
  local chemin="$1"
  shift
  statut="$(printf 'user = "%s:%s"\n' "$cle_id" "$cle_secrete" |
    curl -q --config - --silent --fail --proto '=http,https' --connect-timeout 20 --max-time 900 \
      --retry 2 --aws-sigv4 "aws:amz:$region:s3" --output "$dossier/reponse" \
      --write-out '%{http_code}' "$@" "$adresse/$espace$chemin" 2>/dev/null)"
}
cause_s3() {
  case "${statut%% *}" in
    000 | "") echo "stockage injoignable (SAUVEGARDE_S3_ADRESSE ?)" ;;
    403 | 401) echo "accès refusé par le stockage (clés, région ou droits)" ;;
    404) echo "espace introuvable (SAUVEGARDE_S3_ESPACE ?)" ;;
    *) echo "réponse ${statut%% *} du stockage" ;;
  esac
}

# L'empreinte est signée avec la requête : le stockage refuse un fichier abîmé en route.
empreinte="$(sha256sum "$chiffre" | cut -d ' ' -f 1)"
s3 "/$nom" --upload-file "$chiffre" --header "x-amz-content-sha256: $empreinte" ||
  abandonner "envoi en échec, $(cause_s3)"

s3 "/$nom" --head --write-out '%{http_code} %header{content-length}' || {
  echo "::error::SAUVEGARDE NON VÉRIFIÉE : $nom envoyé, mais sa taille n'a pas pu être relue, $(cause_s3). Rien n'a été effacé." >&2
  exit 1
}
if [ "${statut#* }" != "$taille" ]; then
  # Tronqué, il compterait parmi les 7 dernières réussies.
  if s3 "/$nom" --request DELETE; then
    abandonner "le stockage n'a pas gardé le fichier entier ; il a été effacé, les anciennes sauvegardes sont intactes"
  fi
  abandonner "le stockage n'a pas gardé le fichier entier, et $nom n'a pas pu être effacé : l'effacer à la main"
fi
# Le comptage, dans un fichier voisin : après la copie, qui se suffit à elle-même s'il manque.
comptage_rate() {
  echo "::error::Sauvegarde du jour faite et vérifiée ($nom), mais son comptage n'a pas pu être rangé : $1. Rien n'a été effacé ; relancer le workflow." >&2
  exit 1
}
ecrire_comptage "$lignes" >"$dossier/comptage"
empreinte="$(sha256sum "$dossier/comptage" | cut -d ' ' -f 1)"
s3 "/$nom.lignes" --upload-file "$dossier/comptage" --header "x-amz-content-sha256: $empreinte" || comptage_rate "$(cause_s3)"
s3 "/$nom.lignes" || comptage_rate "relecture impossible, $(cause_s3)"
cmp -s "$dossier/comptage" "$dossier/reponse" || comptage_rate "le stockage ne rend pas ce qui a été envoyé"
echo "Sauvegarde rangée et vérifiée : $nom ($tables tables, $taille octets chiffrés)."

# ── Ménage, une fois la nouvelle copie sûre.
menage_rate() {
  echo "::error::Sauvegarde du jour faite, mais le ménage des anciennes a échoué : $1" >&2
  exit 1
}
s3 "/?list-type=2&prefix=planif-" || menage_rate "liste refusée, $(cause_s3)"
grep -q '<ListBucketResult' "$dossier/reponse" || menage_rate "liste illisible"
# Une page contient 1000 noms, on en garde une trentaine : plus, c'est anormal, on n'efface rien.
grep -q '<IsTruncated>true</IsTruncated>' "$dossier/reponse" && menage_rate "plus de 1000 sauvegardes dans l'espace"
mv "$dossier/reponse" "$dossier/liste"

# Comptage de chaque copie gardée qui a son fichier voisin. Absent (copie d'avant T123b, envoi coupé) :
# seul le poids de cette copie compte.
printf '%s %s\n' "$nom" "$lignes" >"$dossier/comptages"
{ grep -oE '<Key>planif-[0-9]{8}T[0-9]{6}Z\.dump\.age(\.lignes)?</Key>' "$dossier/liste" || true; } | sed -e 's/^<Key>//' -e 's/<\/Key>$//' >"$dossier/noms"
while IFS= read -r voisin; do
  ancien="${voisin%.lignes}"
  if [ "$voisin" = "$ancien" ] || [ "$ancien" = "$nom" ] || ! grep -qxF "$ancien" "$dossier/noms"; then continue; fi
  rm -f "$dossier/reponse"
  s3 "/$voisin" || menage_rate "relecture de $voisin refusée, $(cause_s3)"
  if [ -f "$dossier/reponse" ] && anciennes="$(lire_comptage "$dossier/reponse")"; then
    printf '%s %s\n' "$ancien" "$anciennes" >>"$dossier/comptages"
  else
    echo "::warning::Comptage illisible, ignoré : $voisin"
  fi
done <"$dossier/noms"

code=0
node "$ici/effacement.ts" "$nom" "$dossier/comptages" <"$dossier/liste" >"$dossier/a-effacer" 2>/dev/null || code=$?
if [ "$code" = 3 ]; then
  echo "::error::Sauvegarde du jour faite, mais elle a trop baissé par rapport aux 30 jours de bonnes copies : $(cat "$dossier/a-effacer"). Probable perte de données, ou grosse suppression voulue. Rien n'a été effacé, et rien ne le sera avant une réponse : docs/mise-en-ligne.md, étape 10, « La copie a fondu »." >&2
  exit 1
fi
[ "$code" = 0 ] || menage_rate "liste illisible, ou sans la nouvelle copie"
effaces=0
while IFS= read -r ancien; do
  bien_forme "$ancien" '^planif-[0-9]{8}T[0-9]{6}Z\.dump\.age(\.lignes)?$' || menage_rate "nom inattendu"
  s3 "/$ancien" --request DELETE || menage_rate "effacement refusé, $(cause_s3)"
  [ "$ancien" != "${ancien%.lignes}" ] || effaces=$((effaces + 1))
done <"$dossier/a-effacer"
echo "Anciennes sauvegardes effacées (plus de 30 jours, hors 7 dernières) : $effaces."
