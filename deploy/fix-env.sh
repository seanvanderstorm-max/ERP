#!/usr/bin/env bash
# Idempotent repair of /opt/roofus/.env: values containing '$' (the bcrypt owner hash) must be
# single-quoted, otherwise Docker Compose treats '$2y', '$10', ... as variables and corrupts them.
set -euo pipefail
ENV=/opt/roofus/.env
[ -f "$ENV" ] || { echo "no $ENV yet"; exit 0; }
if grep -q "^DEX_OWNER_HASH=[^']" "$ENV"; then
  sed -i "s/^DEX_OWNER_HASH=\(.*\)$/DEX_OWNER_HASH='\1'/" "$ENV"
  echo "quoted DEX_OWNER_HASH in $ENV"
else
  echo "$ENV already quoted"
fi
# Permissions the app container (uid 1000, non-root) needs on every deploy: read the company
# definition, write backups. Re-applied each time so a manual edit cannot break the deploy.
ROOT=/opt/roofus
mkdir -p "$ROOT/state" "$ROOT/backups"
chmod 755 "$ROOT" "$ROOT/state"
[ -f "$ROOT/state/company.json" ] && chmod 644 "$ROOT/state/company.json"
chown 1000:1000 "$ROOT/backups"; chmod 750 "$ROOT/backups"
ls -ld "$ROOT" "$ROOT/state" "$ROOT/backups"; ls -l "$ROOT/state"
