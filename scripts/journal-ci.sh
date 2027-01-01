#!/usr/bin/env bash
# Lit les journaux de la CI (lecture seule : « gh api », méthode GET), sur ce seul dépôt.
# Usage : scripts/journal-ci.sh <run_id>            jobs en échec ou annulés, avec leurs étapes
#         scripts/journal-ci.sh <run_id> <job_id>   lignes utiles du journal d'un job
# Sortie bornée : environ 200 lignes et 20 000 caractères.
set -euo pipefail
usage() { echo "usage : scripts/journal-ci.sh <run_id> [job_id] (des numéros)" >&2; exit 2; }
[ $# -lt 1 ] || [ $# -gt 2 ] && usage
for a in "$@"; do [[ $a =~ ^[0-9]+$ ]] || usage; done
run=$1; job=${2:-}; depot=thoy-le-duc/Planifications
delai=50
lire() {
  local code=0
  timeout "$delai" gh api -X GET "$@" || code=$?
  [ "$code" = 124 ] && echo "journal-ci : délai de $delai s dépassé, GitHub n'a pas répondu" >&2
  return "$code"
}
# Horodatages, BOM, retours chariot, couleurs et autres caractères de contrôle ; puis tout ce qui
# ressemble à un secret est masqué (le dépôt devient public, GitHub ne masque que les siens).
nettoyer() {
  local valeur="(\"[^\"]*\"|'[^']*'|[^[:space:]\"'=&;,][^[:space:]\"'&;,]*)"
  sed -E -e 's/^\xef\xbb\xbf//' -e 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z ?//' \
    -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/[\x01-\x08\x0b-\x1f\x7f]//g' \
    -e 's#([a-zA-Z][a-zA-Z0-9+.-]*://[^/[:space:]:@]*:)[^/[:space:]]+@#\1***@#g' \
    -e 's/(gh[pousr]_|github_pat_)[A-Za-z0-9_]{16,}/***/g' \
    -e 's#([Bb]earer[[:space:]]+)[A-Za-z0-9._~+/=-]{16,}#\1***#g' \
    -e 's/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/***/g' \
    -e "s/((_KEY|_TOKEN|_SECRET|[Pp][Aa][Ss][Ss][Ww][Oo][Rr][Dd])=)$valeur/\1***/g"
}
# Garde la fin du journal, puis les erreurs et les relevés avec leur voisinage, dans l'ordre.
choisir() {
  awk '
    # s : nombre de blocs gardés ; la sortie compte n lignes et s - 1 séparateurs « [...] ».
    function prendre(i,   t, k) {
      if (i < 1 || i > fin || (i in garde)) return
      t = s + 1 - ((i - 1) in garde) - ((i + 1) in garde)
      k = c + length(l[i]) + 1
      if (n + t > 200 || k + 6 * (t - 1) > plafond) return
      garde[i] = 1; n++; s = t; c = k
    }
    function autour(motif,   i, j) {
      for (i = 1; i <= fin; i++) if (l[i] ~ motif) for (j = i - 3; j <= i + 8; j++) prendre(j)
    }
    # Après « Post job cleanup », il ne reste que le rangement de GitHub : écarté.
    /^Post job cleanup\./ { fini = 1 }
    !fini { l[++fin] = length($0) > 300 ? substr($0, 1, 300) " (coupé)" : $0 }
    END {
      plafond = 9000; for (i = fin; i > fin - 80; i--) prendre(i)
      plafond = 18000
      autour("##\\[error\\]|✘|Error:|error TS|ERR_|FAIL|ROUGE|[0-9]+ (failed|flaky)")
      autour("Timeout|timed out|[Cc]ancel|Expected:|Received:|budget|médiane|relevé|p95")
      for (i = fin; i > 0; i--) prendre(i)
      for (i = 1; i <= fin; i++) if (i in garde) { if (dernier && i > dernier + 1) print "[...]"; print l[i]; dernier = i }
    }'
}
if [ -z "$job" ]; then
  # filter=all : un run relancé garde les échecs de ses tentatives précédentes.
  echecs='select(.conclusion=="failure" or .conclusion=="cancelled")'
  ligne='"\(.id) \(.name) : \(.conclusion) (tentative \(.run_attempt))"'
  etapes="(.steps[]? | $echecs | \"  étape \\(.number) : \\(.name) (\\(.conclusion))\")"
  # Première ligne « #lus=N/M » : jobs reçus sur jobs du run (une seule page de 100 est lue).
  compte='"#lus=\\(.jobs | length)/\\(.total_count)"'
  r=$(lire "repos/$depot/actions/runs/$run/jobs?filter=all&per_page=100" --jq "$compte, (.jobs[] | $echecs | $ligne, $etapes)")
  printf '%s\n' "$r" | awk '
    /^#lus=/ { split(substr($0, 6), v, "/"); if (v[2] + 0 > v[1] + 0) print "attention : " v[1] " jobs lus sur " v[2] ", la suite n’est pas listée"; next }
    $0 == "" { next }
    { if (++n <= 100) print substr($0, 1, 190) }
    END { if (!n) print "aucun job en échec ou annulé"; if (n > 100) print "[liste coupée]" }'
else
  brut=$(mktemp); trap 'rm -f "$brut"' EXIT
  lire "repos/$depot/actions/jobs/$job/logs" > "$brut"
  sortie=$(nettoyer < "$brut" | choisir)
  [[ $sortie =~ [^[:space:]] ]] || { echo "journal-ci : journal vide pour le job $job (expiré, ou job sans sortie)" >&2; exit 1; }
  printf '%s\n' "$sortie"
fi
