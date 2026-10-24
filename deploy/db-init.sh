#!/usr/bin/env bash
# Runs once when the PostgreSQL volume is first created. Creates the RoofUs roles and database
# exactly as the API expects: an owner that runs migrations and a restricted runtime role.
set -euo pipefail
: "${ROOF_OWNER_PASSWORD:?}" "${ROOF_RUNTIME_PASSWORD:?}"
psql -v ON_ERROR_STOP=1 -U postgres -d postgres <<SQL
CREATE ROLE roof_ops_owner LOGIN PASSWORD '${ROOF_OWNER_PASSWORD}' NOSUPERUSER NOBYPASSRLS;
CREATE ROLE roof_ops_runtime LOGIN PASSWORD '${ROOF_RUNTIME_PASSWORD}' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE roofus OWNER roof_ops_owner;
SQL
psql -v ON_ERROR_STOP=1 -U postgres -d roofus -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' -c "COMMENT ON DATABASE roofus IS 'roofus_hosted_pilot'"
