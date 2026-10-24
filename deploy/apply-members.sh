#!/usr/bin/env bash
# Ensures a membership exists for every extra user file (idempotent; existing members are left as is).
set -euo pipefail
cd /opt/roofus/repo
for f in /opt/roofus/state/member-*.json; do
  [ -e "$f" ] || { echo "no extra users"; exit 0; }
  docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env exec -T app node dist/scripts/bootstrap-company.js "/state/$(basename "$f")"
done
