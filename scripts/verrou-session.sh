#!/usr/bin/env bash
# Une seule session de travail à la fois (demande de Théophane, 2026-12-26 : T176 codé deux fois).
# Usage : scripts/verrou-session.sh etat | prendre | rendre | forcer
#   etat     dit si une autre session travaille ; n'écrit rien
#   prendre  réserve le dépôt, ou prolonge sa propre réservation ; code 3 si une autre session travaille
#   rendre   libère, seulement sa propre réservation
#   forcer   prend quand même : seulement si Théophane le demande dans la session en cours
# Le verrou est le dernier commit (vide, donc sans CI) de la branche boucle/verrou. Un push sans --force
# n'est accepté que si personne n'a poussé entre-temps : deux sessions ne peuvent pas le prendre ensemble.
# Une session sans verrou se reconnaît à ses commits récents sur ticket/… ou boucle/… (ligne Claude-Session).
set -euo pipefail
action=${1:-}
case "$action" in etat | prendre | rendre | forcer) ;; *) echo "usage : scripts/verrou-session.sh etat|prendre|rendre|forcer" >&2; exit 2 ;; esac
distant=${VERROU_DISTANT:-origin}
verrou=boucle/verrou
perime=$((6 * 3600)) # un agent peut travailler plus de 3 h sans rien pousser
recent=$((2 * 3600))
moi=${CLAUDE_CODE_REMOTE_SESSION_ID:-}; moi=${moi#cse_}; moi=${moi#session_}
[ -z "$moi" ] && [ "$action" != etat ] && { echo "refus : identifiant de session absent" >&2; exit 2; }
maintenant=$(date +%s)

# Réseau en panne : on échoue, on ne dit jamais « libre » sans avoir vérifié.
git fetch -q --prune "$distant" "+refs/heads/*:refs/remotes/$distant/*" || { echo "refus : impossible de lire le dépôt distant" >&2; exit 2; }

tete=$(git rev-parse -q --verify "refs/remotes/$distant/$verrou" || true)
etat=libre; qui=""; quand=0
if [ -n "$tete" ]; then
  read -r etat qui <<<"$(git log -1 --format=%s "$tete")"
  quand=$(git log -1 --format=%ct "$tete")
fi

occupe=""
if [ "$etat" = pris ] && [ "$qui" != "$moi" ] && [ $((maintenant - quand)) -lt "$perime" ]; then
  occupe="session $qui, verrou pris ou prolongé il y a $(((maintenant - quand) / 60)) min"
fi
while read -r ref; do
  [ "$ref" = "refs/remotes/$distant/$verrou" ] && continue
  while IFS='|' read -r date session; do
    session=${session##*/session_}
    { [ -z "$session" ] || [ "$session" = "$moi" ] || [ $((maintenant - date)) -ge "$recent" ]; } && continue
    # Une session qui a rendu le verrou depuis ce commit a fini.
    [ "$etat" = rendu ] && [ "$qui" = "$session" ] && [ "$quand" -ge "$date" ] && continue
    occupe="${occupe:+$occupe ; }session $session, commit il y a $(((maintenant - date) / 60)) min sur ${ref#refs/remotes/"$distant"/}"
  done < <(git log -1 --format='%ct|%(trailers:key=Claude-Session,valueonly,separator=%x2C)' "$ref")
done < <(git for-each-ref --format='%(refname)' "refs/remotes/$distant/ticket" "refs/remotes/$distant/boucle")

ecrire() {
  local vide c
  vide=$(git hash-object -t tree -w /dev/null)
  c=$(git -c user.name=Claude -c user.email=noreply@anthropic.com commit-tree "$vide" ${tete:+-p "$tete"} -m "$1 $moi")
  git push -q "$distant" "$c:refs/heads/$verrou" 2>/dev/null || { echo "OCCUPÉ : une autre session vient de changer le verrou (ou le push est refusé). Ne rien commencer." >&2; exit 3; }
}

case "$action" in
  etat) if [ -n "$occupe" ]; then echo "OCCUPÉ : $occupe"; else echo "LIBRE : aucune autre session de travail"; fi ;;
  prendre)
    [ -n "$occupe" ] && { echo "OCCUPÉ : $occupe. Ne rien commencer."; exit 3; }
    ecrire pris; echo "PRIS : cette session peut travailler (à prolonger avec « prendre » avant chaque ticket)" ;;
  forcer) ecrire pris; echo "PRIS malgré : ${occupe:-personne}" ;;
  rendre)
    if [ "$etat" = pris ] && [ "$qui" = "$moi" ]; then ecrire rendu; echo "RENDU"; else echo "rien à rendre : le verrou n'est pas à cette session"; fi ;;
esac
