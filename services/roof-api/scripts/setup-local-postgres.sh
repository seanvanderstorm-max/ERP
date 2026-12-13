#!/usr/bin/env bash
# Linux/macOS counterpart of setup-local-postgres.ps1 + local-postgres.ps1.
# Creates an isolated synthetic-only PostgreSQL cluster under ignored .local/ on
# 127.0.0.1:55439 with the same roles, databases, markers and env files the
# Windows scripts produce, using an already-installed PostgreSQL 16+ (PGBIN).
#   scripts/setup-local-postgres.sh init|start|stop|status
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
BASE="$HERE/.local"
DATA="$BASE/data"
MARKER="$BASE/SYNTHETIC-ONLY"
PORT=55439
PGBIN="${PGBIN:-}"
if [[ -z "$PGBIN" ]]; then
  for c in /usr/lib/postgresql/18/bin /usr/lib/postgresql/17/bin /usr/lib/postgresql/16/bin /opt/homebrew/opt/postgresql@16/bin; do
    [[ -x "$c/pg_ctl" ]] && PGBIN="$c" && break
  done
fi
[[ -n "$PGBIN" ]] || { echo "PostgreSQL binaries not found; set PGBIN" >&2; exit 1; }
RUN=()
if [[ "$(id -u)" == "0" ]]; then
  id postgres >/dev/null 2>&1 || useradd -r -s /bin/bash postgres
  mkdir -p "$BASE"; chown -R postgres:postgres "$BASE"
  RUN=(runuser -u postgres --)
fi
action="${1:-status}"
hex() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

if [[ "$action" == "init" ]]; then
  [[ -e "$DATA" ]] && { echo "Cluster path exists; initialization will not overwrite it." >&2; exit 1; }
  mkdir -p "$BASE"; [[ ${#RUN[@]} -gt 0 ]] && chown postgres:postgres "$BASE"
  ADMIN=$(hex); OWNER=$(hex); RUNTIME=$(hex)
  PWFILE="$BASE/bootstrap-password"; printf '%s' "$ADMIN" > "$PWFILE"; [[ ${#RUN[@]} -gt 0 ]] && chown postgres:postgres "$PWFILE"
  "${RUN[@]}" "$PGBIN/initdb" -D "$DATA" -U postgres -A scram-sha-256 --pwfile="$PWFILE" --encoding=UTF8 --locale=C >"$BASE/initdb.log" 2>&1
  rm -f "$PWFILE"
  printf "\nlisten_addresses='127.0.0.1'\nport=%s\nmax_connections=30\nunix_socket_directories='/tmp'\n" "$PORT" >> "$DATA/postgresql.conf"
  printf 'Only synthetic ROOF Phase 1A development data. No production use.' > "$MARKER"
  printf 'DATABASE_URL=postgresql://roof_ops_runtime:%s@127.0.0.1:%s/roof_phase1a_test\nMIGRATION_DATABASE_URL=postgresql://roof_ops_owner:%s@127.0.0.1:%s/roof_phase1a_test\nROOF_TEST_DATABASE=roof_phase1a_synthetic\nROOF_PG_BIN=%s\n' "$RUNTIME" "$PORT" "$OWNER" "$PORT" "$PGBIN" > "$BASE/development.env"
  printf '{"password":"%s","ownerPassword":"%s","runtimePassword":"%s"}\n' "$ADMIN" "$OWNER" "$RUNTIME" > "$BASE/admin.json"
  chmod 600 "$BASE/development.env" "$BASE/admin.json"
fi
[[ -f "$MARKER" ]] || { echo "Synthetic-only cluster marker is required." >&2; exit 1; }
if [[ "$action" == "start" || "$action" == "init" ]]; then
  if ! "${RUN[@]}" "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
    "${RUN[@]}" "$PGBIN/pg_ctl" -D "$DATA" -l "$BASE/postgres.log" -w start >/dev/null
  fi
fi
if [[ "$action" == "init" ]]; then
  ADMIN=$(sed -n 's/.*"password":"\([0-9a-f]*\)".*/\1/p' "$BASE/admin.json")
  OWNER=$(sed -n 's/.*"ownerPassword":"\([0-9a-f]*\)".*/\1/p' "$BASE/admin.json")
  RUNTIME=$(sed -n 's/.*"runtimePassword":"\([0-9a-f]*\)".*/\1/p' "$BASE/admin.json")
  export PGPASSWORD="$ADMIN"
  P=("$PGBIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1)
  "${P[@]}" -d postgres -c "CREATE ROLE roof_ops_owner LOGIN PASSWORD '$OWNER' NOSUPERUSER NOBYPASSRLS" \
     -c "CREATE ROLE roof_ops_runtime LOGIN PASSWORD '$RUNTIME' NOSUPERUSER NOBYPASSRLS" \
     -c 'CREATE DATABASE roof_phase1a_test OWNER roof_ops_owner' -c 'CREATE DATABASE roof_phase1a_restore OWNER roof_ops_owner' >/dev/null
  "${P[@]}" -d roof_phase1a_test -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' -c "COMMENT ON DATABASE roof_phase1a_test IS 'roof_phase1a_synthetic'" >/dev/null
  "${P[@]}" -d roof_phase1a_restore -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' -c "COMMENT ON DATABASE roof_phase1a_restore IS 'roof_phase1a_synthetic_restore'" >/dev/null
  unset PGPASSWORD
  echo "Synthetic cluster initialised on 127.0.0.1:$PORT; env in .local/development.env"
fi
if [[ "$action" == "stop" ]]; then "${RUN[@]}" "$PGBIN/pg_ctl" -D "$DATA" -w -m fast stop; fi
if [[ "$action" == "status" ]]; then "${RUN[@]}" "$PGBIN/pg_ctl" -D "$DATA" status; fi
