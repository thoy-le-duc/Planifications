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
lire() { timeout 50 gh api -X GET "$@"; }
# Horodatages, BOM, retours chariot, couleurs et autres caractères de contrôle.
nettoyer() {
  sed -E -e 's/^\xef\xbb\xbf//' -e 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z ?//' \
    -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/[\x01-\x08\x0b-\x1f\x7f]//g'
}
# Garde la fin du journal, puis les erreurs et les relevés avec leur voisinage, dans l'ordre.
choisir() {
  awk '
    function prendre(i) {
      if (i < 1 || i > fin || (i in garde) || n >= 150 || c + length(l[i]) + 1 > plafond) return
      garde[i] = 1; n++; c += length(l[i]) + 1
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
  r=$(lire "repos/$depot/actions/runs/$run/jobs?filter=all&per_page=100" --jq ".jobs[] | $echecs | $ligne, $etapes")
  printf '%s\n' "${r:-aucun job en échec ou annulé}" | awk 'NR <= 100 { print substr($0, 1, 190) }'
else
  lire "repos/$depot/actions/jobs/$job/logs" | nettoyer | choisir
fi
