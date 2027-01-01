#!/usr/bin/env bash
# Hook PreToolUse de l'agent lecteur-ci : seule commande admise, « scripts/journal-ci.sh » suivi
# d'un ou deux numéros. Code 0 : admis. Code 2 : refusé. Refus par défaut (entrée illisible, node absent).
node -e '
  const e = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const c = e.tool_name === "Bash" ? e.tool_input.command : undefined;
  // Sans drapeau « m » : « $ » est la vraie fin, un saut de ligne même final est refusé.
  process.exit(typeof c === "string" && /^scripts\/journal-ci\.sh [0-9]+( [0-9]+)?$/.test(c) ? 0 : 1);
' 2>/dev/null && exit 0
echo "refus : lecteur-ci ne lance que « scripts/journal-ci.sh <run_id> [job_id] »" >&2
exit 2
