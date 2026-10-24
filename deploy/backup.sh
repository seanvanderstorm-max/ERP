#!/usr/bin/env bash
# Nightly logical backup of the RoofUs database.
#   env: DATABASE_URL (required), BACKUP_DIR (required), KEEP (default 14)
# Writes BACKUP_DIR/roofus-YYYYMMDD-HHMMSS.dump (pg_dump custom format) and a .sha256
# beside it, then prunes to the newest KEEP dumps. Exits non-zero on any failure so
# cron/compose logs show it; a missing backup must never look like success.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
# Forced row-level security hides rows from the owner role, so dumps run as the server superuser.
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
hostdb="${DATABASE_URL#*@}"; hostdb="${hostdb%%\?*}"
DUMP_URL="postgres://postgres:${POSTGRES_PASSWORD}@${hostdb}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"
KEEP="${KEEP:-14}"

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%d-%H%M%S)"
out="$BACKUP_DIR/roofus-$stamp.dump"
tmp="$out.partial"

pg_dump --format=custom --no-owner --no-acl --dbname="$DUMP_URL" --schema=roof_ops --file="$tmp"
mv "$tmp" "$out"
( cd "$BACKUP_DIR" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256" )

# Prune: keep newest KEEP dumps (by name, which sorts chronologically) plus their checksums.
mapfile -t all < <(ls -1 "$BACKUP_DIR"/roofus-*.dump 2>/dev/null | sort)
count=${#all[@]}
if (( count > KEEP )); then
  for old in "${all[@]:0:count-KEEP}"; do
    rm -f "$old" "$old.sha256"
  done
fi

size=$(stat -c %s "$out")
echo "backup ok: $out ($size bytes), $(ls -1 "$BACKUP_DIR"/roofus-*.dump | wc -l) retained"
