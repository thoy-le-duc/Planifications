#!/usr/bin/env bash
# T183 : compare ce que la dictée écrit dans ce dossier et dans une autre version (branche ou commit), sur tous les bancs
# de phrases d'ici. Code de sortie 1 si une phrase écrit plus faux qu'avant.
#   scripts/comparer-dictee.sh origin/main
set -euo pipefail
ref="${1:?usage : scripts/comparer-dictee.sh <branche ou commit>}"
racine="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
travail="$(mktemp -d)"
trap 'git -C "$racine" worktree remove --force "$travail/avant" 2>/dev/null || true; rm -rf "$travail"' EXIT
git -C "$racine" worktree add --detach --quiet "$travail/avant" "$ref"
(cd "$travail/avant" && pnpm install --offline --frozen-lockfile --silent)
# Les phrases d'ici, le code d'avant.
dicter=apps/web/src/ecrans/dicter
cp "$racine/$dicter/test/"* "$travail/avant/$dicter/test/"
cp "$racine/$dicter/comparer-bancs.test.ts" "$travail/avant/$dicter/"
lancer() { (cd "$1/apps/web" && COMPARER_SORTIE="$2" pnpm vitest run "src/ecrans/dicter/comparer-bancs.test.ts" >"$2.log" 2>&1) || { tail -40 "$2.log"; exit 1; }; }
lancer "$travail/avant" "$travail/avant.json" &
avant=$!
lancer "$racine" "$travail/apres.json"
wait "$avant"
node "$racine/scripts/comparer-dictee.ts" "$travail/avant.json" "$travail/apres.json"
