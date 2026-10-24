#!/usr/bin/env bash
# Restore drill: restores the newest backup into an isolated scratch database,
# compares per-table row counts with the live database, prints a report and
# PASS/FAIL, then drops the scratch database. Exit code 0 only on PASS.
#   env: DATABASE_URL (live db, required), BACKUP_DIR (required)
# The scratch database is created on the same server as DATABASE_URL and named
# <livedb>_restore_check. It is always dropped, even on failure.
set -uo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
# Forced row-level security hides rows from the owner role, so dump/restore/count run as the server superuser.
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
hostdb="${DATABASE_URL#*@}"; hostdb="${hostdb%%\?*}"
DUMP_URL="postgres://postgres:${POSTGRES_PASSWORD}@${hostdb}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"

latest=$(ls -1 "$BACKUP_DIR"/roofus-*.dump 2>/dev/null | sort | tail -n1 || true)
if [[ -z "$latest" ]]; then echo "FAIL no backups found in $BACKUP_DIR"; exit 1; fi

if ! ( cd "$BACKUP_DIR" && sha256sum -c --quiet "$(basename "$latest").sha256" ); then
  echo "FAIL checksum mismatch for $latest"; exit 1
fi

# Split DATABASE_URL into server URL + database name.
livedb="${DUMP_URL##*/}"; livedb="${livedb%%\?*}"
base="${DUMP_URL%/*}"
scratch="${livedb}_restore_check"
# Creating/dropping the scratch database needs the server superuser (POSTGRES_PASSWORD from .env).
hostport="${base#*@}"
admin_url="postgres://postgres:${POSTGRES_PASSWORD:?POSTGRES_PASSWORD required}@${hostport}/postgres"

cleanup() { psql "$admin_url" -qc "drop database if exists \"$scratch\"" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

start=$(date +%s)
echo "restore drill: $(basename "$latest") -> $scratch"
if ! psql "$admin_url" -qc "create database \"$scratch\" OWNER roof_ops_owner"; then echo "FAIL could not create scratch database"; exit 1; fi
if ! pg_restore --no-owner --no-acl --dbname="$base/$scratch" "$latest" 2>/tmp/restore-verify.err; then
  echo "pg_restore reported errors:"; sed 's/^/  /' /tmp/restore-verify.err
  echo "FAIL restore errored"; exit 1
fi
elapsed=$(( $(date +%s) - start ))

counts() {
  psql "$1" -Atc "select tablename from pg_tables where schemaname='roof_ops' order by 1" | while read -r t; do
    [[ -z "$t" ]] && continue
    printf '%s %s\n' "$t" "$(psql "$1" -Atc "select count(*) from roof_ops.\"$t\"")"
  done
}
live=$(counts "$DUMP_URL")
restored=$(counts "$base/$scratch")

status=PASS
echo "table live restored result"
while read -r t n; do
  r=$(awk -v t="$t" '$1==t {print $2}' <<<"$restored")
  r="${r:-missing}"
  if [[ "$n" == "$r" ]]; then echo "$t $n $r match"; else echo "$t $n $r mismatch"; status=FAIL; fi
done <<<"$live"
# Tables present only in the restore (should not happen) also fail.
while read -r t n; do
  grep -q "^$t " <<<"$live" || { echo "$t missing $n mismatch"; status=FAIL; }
done <<<"$restored"

echo "$status restore of $(basename "$latest") in ${elapsed}s (RTO sample); backup age $(( ( $(date +%s) - $(stat -c %Y "$latest") ) / 60 )) min (RPO sample)"
[[ $status == PASS ]]
