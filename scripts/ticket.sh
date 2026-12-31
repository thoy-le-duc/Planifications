#!/usr/bin/env bash
# Un ticket commencé par une session n'est pas recommencé par une autre (demande de Théophane, 2026-12-26 :
# T176 codé deux fois). Plusieurs sessions peuvent travailler ensemble, sur des tickets différents.
# Usage : scripts/ticket.sh en-cours | prendre <Txx> | reprendre <Txx> | rendre <Txx>
#   en-cours   liste les tickets commencés ; n'écrit rien
#   prendre    réserve le ticket ; code 3 s'il est commencé ailleurs ou déjà fait
#   reprendre  continue un ticket laissé en plan depuis plus de 12 h (jamais un ticket actif)
#   rendre     libère le ticket (fini ou abandonné)
# Les réservations sont le fichier « tickets » de la branche boucle/tickets-en-cours (sans CI). Un push sans --force
# n'est accepté que si personne n'a poussé entre-temps : deux sessions ne peuvent pas prendre le même ticket.
# Une session qui n'a rien réservé se reconnaît quand même à sa branche ticket/<Txx>-… pas encore fusionnée.
set -euo pipefail
usage() { echo "usage : scripts/ticket.sh en-cours | prendre|reprendre|rendre <Txx>" >&2; exit 2; }
action=${1:-}; t=${2:-}
case "$action" in en-cours) ;; prendre | reprendre | rendre) [[ "$t" =~ ^T[0-9]+[a-z]*$ ]] || usage ;; *) usage ;; esac
distant=${TICKET_DISTANT:-origin}
registre=boucle/tickets-en-cours
actif=$((12 * 3600))
moi=${CLAUDE_CODE_REMOTE_SESSION_ID:-}; moi=${moi#cse_}; moi=${moi#session_}
[ -z "$moi" ] && [ "$action" != en-cours ] && { echo "refus : identifiant de session absent" >&2; exit 2; }
ref() { echo "refs/remotes/$distant/$1"; }
lire() {
  # Réseau en panne : on échoue, on ne dit jamais « libre » sans avoir vérifié.
  git fetch -q --prune "$distant" "+refs/heads/*:refs/remotes/$distant/*" || { echo "refus : impossible de lire le dépôt distant" >&2; exit 2; }
  tete=$(git rev-parse -q --verify "$(ref $registre)" || true)
  liste=""; [ -n "$tete" ] && liste=$(git show "$tete:tickets")
  maintenant=$(date +%s)
}
duree() { local m=$(((maintenant - $1) / 60)); if [ $m -lt 120 ]; then echo "$m min"; else echo "$((m / 60)) h"; fi; }

# « ticket|session|date|où » : les réservations, puis les branches de ticket pas fusionnées dans main.
commences() {
  [ -n "$liste" ] && awk -F'\t' 'NF >= 3 { print $1 "|" $2 "|" $3 "|réservé" }' <<<"$liste"
  git for-each-ref --no-merged "$(ref main)" --format='%(refname)|%(committerdate:unix)' "$(ref ticket)" | while IFS='|' read -r r date; do
    b=${r#"$(ref ticket)"/}; s=$(git log -1 --format='%(trailers:key=Claude-Session,valueonly,separator=%x2C)' "$r")
    echo "${b%%-*}|${s##*/session_}|$date|branche ticket/$b"
  done
}

ecrire() { # $1 : « pris » ou « rendu » ; code 1 si une autre session a écrit entre-temps
  local nouvelle blob arbre c
  nouvelle=$(awk -F'\t' -v t="$t" 'NF && $1 != t' <<<"$liste")
  [ "$1" = pris ] && nouvelle=$(printf '%s\n%s\t%s\t%s' "$nouvelle" "$t" "$moi" "$maintenant" | sed '/^$/d')
  blob=$(git hash-object -w --stdin <<<"$nouvelle")
  arbre=$(printf '100644 blob %s\ttickets\n' "$blob" | git mktree)
  c=$(git -c user.name=Claude -c user.email=noreply@anthropic.com commit-tree "$arbre" ${tete:+-p "$tete"} -m "$t $1")
  git push -q "$distant" "$c:refs/heads/$registre" 2>/dev/null
}

if [ "$action" = en-cours ]; then
  lire; n=0
  while IFS='|' read -r x s d ou; do
    [ $((maintenant - d)) -lt "$actif" ] || continue
    n=$((n + 1)); echo "$x : il y a $(duree "$d"), $ou$([ -n "$moi" ] && [ "$s" = "$moi" ] && echo ' (cette session)' || true)"
  done < <(commences | sort -V)
  [ $n -gt 0 ] || echo "aucun ticket en cours"
  exit 0
fi

for _ in 1 2 3 4 5; do
  lire
  if [ "$action" = rendre ]; then
    awk -F'\t' -v t="$t" -v m="$moi" '$1 == t && $2 == m { v = 1 } END { exit !v }' <<<"$liste" || { echo "rien à rendre : $t n'est pas réservé par cette session"; exit 0; }
    ecrire rendu && { echo "RENDU : $t"; exit 0; }
    sleep 1; continue
  fi
  if git show "$(ref main):docs/backlog/README.md" 2>/dev/null | grep -F "| [$t](" | grep -qE '\| fait[^|]*\|[[:space:]]*$'; then echo "DÉJÀ FAIT : $t, d'après docs/backlog/README.md de main"; exit 3; fi
  plan=""
  while IFS='|' read -r x s d ou; do
    { [ "$x" != "$t" ] || [ "$s" = "$moi" ]; } && continue
    if [ $((maintenant - d)) -lt "$actif" ]; then echo "DÉJÀ COMMENCÉ : $t, par une autre session, il y a $(duree "$d") ($ou). Prendre un autre ticket."; exit 3; fi
    plan="${plan:+$plan ; }$ou, il y a $(duree "$d")"
  done < <(commences)
  if [ -n "$plan" ] && [ "$action" = prendre ]; then echo "LAISSÉ EN PLAN : $t ($plan). Lire ce qui existe, puis « reprendre $t » pour le continuer au lieu de le refaire."; exit 3; fi
  ecrire pris && { echo "PRIS : $t"; exit 0; }
  sleep 1 # Une autre session vient d'écrire : on relit et on revérifie.
done
echo "refus : réservation impossible après 5 essais" >&2; exit 2
