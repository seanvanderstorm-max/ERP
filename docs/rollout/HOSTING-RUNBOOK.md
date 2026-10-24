# RoofUs hosting runbook (erp.seanharris.net)

Server: Netcup Debian `152.53.83.211`, code at `/opt/roofus/repo`, secrets at `/opt/roofus/.env`. Compose: `cd /opt/roofus/repo && docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env ...`. All commands below run on the server as root (`ssh root@152.53.83.211`) unless marked **laptop**, where a double-click file in `deploy` does it for you.

## Health

- Public: [https://erp.seanharris.net/health](https://erp.seanharris.net/health) → `{"status":"ok","service":"roof-operational-api",...}` (process alive). [https://erp.seanharris.net/ready](https://erp.seanharris.net/ready) checks the migrated database, forced RLS and the runtime role; a non-200 there means the database or migrations; a connection error means Caddy/DNS/firewall.
- Containers: `cd /opt/roofus/repo && docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env ps` (**laptop:** `deploy\Server Status.cmd`)

## Logs

```sh
cd /opt/roofus
docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env logs --tail=100 app   # API
docker compose logs --tail=100 caddy   # HTTPS front door, certificate issuance
docker compose logs --tail=100 db
```
**laptop:** `deploy\Server Logs.cmd`. Logs rotate at 10 MB × 7 files per container.

## Deploy / rollback

- Deploy: **laptop** `deploy\Deploy RoofUs.cmd` (uploads, rebuilds, migrates, health-checks).
- Rollback code: re-run the deploy from the previous git commit (`git checkout <sha>` in the repo, then deploy). Migrations are forward-only; a rollback that needs schema changes is a new migration.
- Data is never altered by a deploy.

## Backups

- Nightly at 03:45 America/Chicago via `/etc/cron.d/roofus-backup` → `ops/backup.sh` inside the app container → `/opt/roofus/backups/roofus-YYYYMMDD-HHMMSS.dump` + `.sha256`. Newest 14 kept. Log: `/opt/roofus/backups/backup.log`.
- Manual backup: `cd /opt/roofus/repo && docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env exec -T app ops/backup.sh`
- The host's own 03:30 backup job (set up for the Prospector services) should include `/opt/roofus/backups` so dumps also leave the box; confirm when wiring that job.

## Restore drill (required after every release that touches persistence)

**laptop:** `deploy\Verify Backup Restore.cmd`, or on the server:

```sh
cd /opt/roofus/repo && docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env exec -T app ops/restore-verify.sh
```

It restores the newest dump into `roofus_restore_check`, compares per-table row counts with live, prints `PASS`/`FAIL` with a timing sample, and drops the scratch database. Paste each run below.

### Restore drills

| Date (Chicago) | Backup file | Result | Restore seconds | Notes |
|---|---|---|---|---|
| 2026-10-23 19:56 | roofus-20261024-005624.dump (439,574 bytes) | PASS | 2 | First server drill after the H1 deploy; all table counts matched (tenant 1/1); backup age 0 min; /demo 200 and the three Prospector listeners unaffected |

## Full restore (disaster)

1. `cd /opt/roofus/repo && docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env stop app`
2. `docker compose exec -T db psql -U roofus -d postgres -c "drop database roofus" -c "create database roofus"`
3. `docker compose exec -T app pg_restore --no-owner --no-acl --dbname="$DATABASE_URL" /backups/<file>.dump`
4. `docker compose start app` and check `/health`.
5. Record the event here with cause and data-loss window.

## Users

- First owner: created by the bootstrap (`company.json`) on first deploy; sign-in accounts live in Dex (`/opt/roofus/.env` DEX_OWNER_*). More users: add `staticPasswords` entries to `deploy/dex.yaml` via env, then provision membership with `node dist/scripts/bootstrap-company.js` using a new `owner.subject`.
- Role grants are edited with `scripts/provision-identity.ts` membership JSON (see services/roof-api/README.md).

## Secrets

`/opt/roofus/.env` holds `POSTGRES_PASSWORD`, `ROOF_OWNER_PASSWORD`, `ROOF_RUNTIME_PASSWORD`, `ROOF_OIDC_CLIENT_SECRET`, `DEX_OWNER_HASH`. Rotating the OIDC client secret logs everyone out (edit `.env`, `docker compose ... up -d app dex`). Rotating the database password requires changing it in PostgreSQL and in both `.env` lines, then restarting `app`. Never paste these into chat, tickets, or the repo.

## Incident checklist

1. `/health` and `docker compose ps`.
2. Logs for `app`, then `caddy`, then `db`.
3. If the database volume is damaged: full restore above.
4. Write the timeline, cause and fix in this file under a dated heading.

## H1 deploy fixes (October 23, 2026)

Found while executing the first deploy, all fixed in `deploy/`: Windows OpenSSH needs `-n` or it hangs; PowerShell 5.1 strips embedded quotes, so remote logic lives in server-side scripts (`wait-healthy.sh`, `fix-env.sh`); the bcrypt owner hash must be single-quoted in `.env` or Compose expands `$2y`; Caddy/Dex now share a dedicated `net` container's namespace so an API restart cannot strand them; Dex config uses gomplate `{{ getenv }}` plus `hashFromEnv`/`secretEnv`, and the deploy restarts Caddy/Dex so bind-mounted config reloads; the backup host directory is `ROOFUS_BACKUP_HOST_DIR` (the old reuse of `BACKUP_DIR=/backups` mounted a root-owned host folder); `fix-env.sh` re-applies state/backup permissions on every deploy so the non-root app can read `company.json` and write dumps.
