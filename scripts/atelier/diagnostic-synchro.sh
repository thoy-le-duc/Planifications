#!/usr/bin/env bash
# Atelier : état de la synchro (instance PowerSync et réplication côté base), écrit dans le dossier $1 (chiffré ensuite).
set -uo pipefail
sortie="$1"
mkdir -p "$sortie"
racine="$(cd "$(dirname "$0")/../.." && pwd)"
psql "$DATABASE_URL_PRODUCTION" -X -c "SELECT slot_name, plugin, active, wal_status, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)) AS retard FROM pg_replication_slots" \
  -c "SELECT pubname, puballtables FROM pg_publication" \
  -c "SELECT tablename FROM pg_publication_tables WHERE pubname = 'powersync' AND tablename IN ('batiment','zone','emplacement','ferme','membre')" > "$sortie/base.txt" 2>&1
export PS_ADMIN_TOKEN="${POWERSYNC_ADMIN_TOKEN:-}" INSTANCE_ID="${POWERSYNC_INSTANCE_ID:-}"
copie="$(mktemp -d)/powersync"
cp -R "$racine/powersync" "$copie"
printf 'type: cloud\ninstance_id: "%s"\norg_id: "%s"\nproject_id: "%s"\n' "$INSTANCE_ID" "${POWERSYNC_ORG_ID:-}" "${POWERSYNC_PROJECT_ID:-}" > "$copie/cli.yaml"
NO_COLOR=1 pnpm --dir "$racine/scripts/powersync-cli" exec powersync fetch instances --output json > "$sortie/instances.txt" 2>&1
NO_COLOR=1 pnpm --dir "$racine/scripts/powersync-cli" exec powersync fetch status --directory="$copie" > "$sortie/status.txt" 2>&1
NO_COLOR=1 pnpm --dir "$racine/scripts/powersync-cli" exec powersync fetch status --directory="$copie" --output json > "$sortie/status.json" 2>&1
exit 0
