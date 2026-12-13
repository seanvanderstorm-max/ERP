#!/usr/bin/env bash
# Restore the newest backup to a uniquely named, run-owned scratch database.
# Compare table names and row counts only; this does not establish content,
# permissions, external files, or full disaster-recovery readiness.
set -uo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"

hostdb="${DATABASE_URL#*@}"; hostdb="${hostdb%%\?*}"
DUMP_URL="postgres://postgres:${POSTGRES_PASSWORD}@${hostdb}"
livedb="${DUMP_URL##*/}"; livedb="${livedb%%\?*}"
base="${DUMP_URL%/*}"
hostport="${base#*@}"
admin_url="postgres://postgres:${POSTGRES_PASSWORD}@${hostport}/postgres"

# Strict identifiers prevent accidental catalog queries or DDL against an
# unexpected database. A random name avoids other drills' scratch databases.
if [[ ! "$livedb" =~ ^[A-Za-z_][A-Za-z0-9_]{0,62}$ ]]; then
  echo 'FAIL unsafe live database name'; exit 1
fi
nonce=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n') || { echo 'FAIL scratch identity generation'; exit 1; }
if [[ ! "$nonce" =~ ^[a-f0-9]{32}$ ]]; then echo 'FAIL scratch identity generation'; exit 1; fi
scratch="roofus_restore_${nonce}"
marker="roofus-restore-drill:${nonce}"
created=0; marked=0; scratch_oid=''

sql() { psql -X -v ON_ERROR_STOP=1 -At "$1" -c "$2"; }
identity() {
  sql "$admin_url" "SELECT d.oid::text || '|' || pg_get_userbyid(d.datdba) || '|' || coalesce(shobj_description(d.oid,'pg_database'),'') FROM pg_database d WHERE d.datname='$scratch'"
}
drop_owned() {
  local actual
  if (( marked )) && actual=$(identity) && [[ "$actual" == "$scratch_oid|roof_ops_owner|$marker" ]]; then
    if sql "$admin_url" "DROP DATABASE \"$scratch\"" >/dev/null; then created=0; return 0; fi
    echo "FAIL scratch cleanup failed: $scratch" >&2
  else
    echo "FAIL scratch cleanup refused; identity not verified: $scratch" >&2
  fi
  return 1
}
cleanup() {
  local status=$?
  trap - EXIT
  if (( created )); then
    drop_owned || status=1
  fi
  exit "$status"
}
trap cleanup EXIT

latest=$(ls -1 "$BACKUP_DIR"/roofus-*.dump 2>/dev/null | sort | tail -n1 || true)
if [[ -z "$latest" ]]; then echo "FAIL no backups found in $BACKUP_DIR"; exit 1; fi
if ! ( cd "$BACKUP_DIR" && sha256sum -c --quiet "$(basename "$latest").sha256" ); then
  echo "FAIL checksum mismatch for $latest"; exit 1
fi

# Never remove a pre-existing database, even if it happens to have our name.
existing=$(identity) || { echo 'FAIL scratch collision check'; exit 1; }
if [[ -n "$existing" ]]; then echo "FAIL scratch database already exists: $scratch"; exit 1; fi

start=$(date +%s)
echo "restore drill: $(basename "$latest") -> $scratch"
if ! sql "$admin_url" "CREATE DATABASE \"$scratch\" OWNER roof_ops_owner" >/dev/null; then
  echo 'FAIL could not create scratch database'; exit 1
fi
created=1
unmarked=$(identity) || { echo 'FAIL scratch identity read'; exit 1; }
if [[ ! "$unmarked" =~ ^([0-9]+)\|roof_ops_owner\|$ ]]; then echo 'FAIL scratch owner or identity mismatch'; exit 1; fi
scratch_oid="${BASH_REMATCH[1]}"
if ! sql "$admin_url" "COMMENT ON DATABASE \"$scratch\" IS '$marker'" >/dev/null; then
  echo 'FAIL could not mark scratch database'; exit 1
fi
actual=$(identity) || { echo 'FAIL scratch marker read'; exit 1; }
if [[ "$actual" != "$scratch_oid|roof_ops_owner|$marker" ]]; then echo 'FAIL scratch marker mismatch'; exit 1; fi
marked=1

if ! pg_restore --no-owner --no-acl --dbname="$base/$scratch" "$latest"; then
  echo 'FAIL restore errored'; exit 1
fi
elapsed=$(( $(date +%s) - start ))

counts() {
  local url="$1" tables t n required
  tables=$(sql "$url" "SELECT tablename FROM pg_tables WHERE schemaname='roof_ops' ORDER BY 1") || return 1
  [[ -n "$tables" ]] || return 1
  for required in tenant legal_entity branch schema_migration; do
    grep -Fxq "$required" <<< "$tables" || return 1
  done
  while IFS= read -r t; do
    [[ "$t" =~ ^[a-z_][a-z0-9_]*$ ]] || return 1
    n=$(sql "$url" "SELECT count(*) FROM roof_ops.\"$t\"") || return 1
    [[ "$n" =~ ^[0-9]+$ ]] || return 1
    printf '%s %s\n' "$t" "$n"
  done <<< "$tables"
}
live=$(counts "$DUMP_URL") || { echo 'FAIL live table count query'; exit 1; }
restored=$(counts "$base/$scratch") || { echo 'FAIL restored table count query'; exit 1; }

status=PASS
echo 'table live restored result'
while read -r t n; do
  r=$(awk -v t="$t" '$1==t {print $2}' <<<"$restored")
  r="${r:-missing}"
  if [[ "$n" == "$r" ]]; then echo "$t $n $r match"; else echo "$t $n $r mismatch"; status=FAIL; fi
done <<<"$live"
while read -r t n; do
  if ! awk -v t="$t" '$1==t {found=1} END {exit !found}' <<<"$live"; then
    echo "$t missing $n mismatch"; status=FAIL
  fi
done <<<"$restored"

if [[ "$status" != PASS ]]; then echo 'FAIL restored table counts differ'; exit 1; fi
mtime=$(stat -c %Y "$latest") || { echo 'FAIL backup age unavailable'; exit 1; }
if [[ ! "$mtime" =~ ^[0-9]+$ ]]; then echo 'FAIL backup age unavailable'; exit 1; fi
if ! drop_owned; then exit 1; fi
echo "PASS restore of $(basename "$latest") in ${elapsed}s (RTO sample); backup age $(( ( $(date +%s) - mtime ) / 60 )) min (RPO sample)"
echo 'Scope: backup checksum, restore, table names and row counts only; row contents, permissions and full disaster recovery are not verified.'
