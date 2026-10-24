# Hosting RoofUs at erp.seanharris.net

Everything here runs from Sean's Windows laptop with double-click files in this `deploy` folder. They use the same SSH key as the "Server Access" shortcuts. The Claude workspace cannot reach the server, so these steps are yours.

## What ends up where

| Thing | Where |
|---|---|
| Server | Netcup Debian host `152.53.83.211` (also runs Kangaroo Prospector :8765, Activus :8766, Roofing Prospector :8767 — untouched) |
| Code | `/opt/roofus/repo` (uploaded by the deploy script; no git on the server) |
| Secrets | `/opt/roofus/.env` — generated once by the bootstrap, never in the repo |
| Company + owner definition | `/opt/roofus/state/company.json` |
| Containers | `roofus-app-1` (API + web, owns ports 80/443), `roofus-caddy-1` (HTTPS), `roofus-dex-1` (sign-in), `roofus-db-1` (PostgreSQL 16) |
| Backups | `/opt/roofus/backups/roofus-YYYYMMDD-HHMMSS.dump`, nightly 03:45 Chicago, newest 14 kept |
| Public URL | `https://erp.seanharris.net` — `/workspace` is the protected app, `/demo` stays the public sample |
| Sign-in | `https://erp.seanharris.net/dex` (Dex, email + password you set during bootstrap) |

Shadow-ledger posting (`ROOF_*_SHADOW_POSTING`) is deliberately **not** enabled on the hosted database: it is only permitted on marked synthetic test databases. Hosting the app does not release financial posting. QuickBooks remains authoritative.

## Step 1 — DNS in Netlify (one time, ~2 minutes)

`erp.seanharris.net` currently points at the Netlify site (the public demo). Moving it to the server is what makes the real app reachable; the server also serves `/demo`, so nothing public is lost. The old Netlify site stays as a fallback.

1. Sign in at [https://app.netlify.com](https://app.netlify.com).
2. Left sidebar → **Domains** → tap **seanharris.net**.
3. In **DNS records**, find the record whose **Name** is `erp` (it will be a `NETLIFY` or `CNAME` type pointing at the site). Tap **Options → Delete**.
4. Tap **Add new record**: Type `A`, Name `erp`, Value `152.53.83.211`, TTL default. **Save**.
5. Check propagation at [https://dnschecker.org/#A/erp.seanharris.net](https://dnschecker.org/#A/erp.seanharris.net). When most rows show `152.53.83.211`, continue (1–10 minutes usually).

If the record is attached to the Netlify site as a custom domain, Netlify may refuse to delete it until you remove the domain from the site first: open the site → **Domain management** → next to `erp.seanharris.net` tap **Options → Remove domain**, then do steps 3–4.

## Step 2 — First-time deploy (one time, ~10–15 minutes)

Double-click **First-Time Deploy RoofUs.cmd** in this folder. It:

1. checks SSH access and uploads the code;
2. runs the server bootstrap, which **asks you for the owner login email, display name and password** (the password is hashed on the server and never stored in plain text);
3. opens ports 80/443 in the server firewall if one is active;
4. builds the image (web UI + API) and starts the four containers;
5. applies all 33 database migrations;
6. creates the pilot company and your owner membership;
7. fetches `https://erp.seanharris.net/health` until it answers.

If the final health check times out on the very first run, it is almost always the certificate still being issued or DNS still propagating. Wait two minutes and double-click **Deploy RoofUs.cmd**.

Before the first deploy you may edit `/opt/roofus/state/company.json` on the server (company name, branch names) — defaults are "Pilot roofing company" / "Main office". Changing names later is a normal in-app edit.

## Step 3 — Sign in

Open [https://erp.seanharris.net/workspace](https://erp.seanharris.net/workspace) on your phone, tap **Sign in to RoofUs**, and use the email/password from step 2.

## Add another user

Double-click `Add RoofUs User.cmd`. It uploads the latest files, then asks in that window for the new person's email, display name and password (typed twice, 12+ characters; nothing appears while typing the password). It then redeploys and gives that login full access, the same as the owner. Up to four extra users (slots 2–5). The new person signs in at https://erp.seanharris.net/workspace.

## Every later deploy

Double-click **Deploy RoofUs.cmd**. Data is never touched by a deploy: PostgreSQL lives in a Docker volume plus nightly dumps.

## Verify a backup can be restored (required after first deploy)

Double-click **Verify Backup Restore.cmd**. It restores the newest dump into a scratch database on the server, compares row counts for every `roof_ops` table, prints PASS/FAIL with timing, and drops the scratch database. Paste the output into `docs/rollout/HOSTING-RUNBOOK.md` under "Restore drills".

## Troubleshooting

| Symptom | What to do |
|---|---|
| `Cannot reach root@152.53.83.211` | Server off or key moved; try **4 - Server health.cmd** from Server Access |
| Certificate error in the browser | DNS not propagated yet, or TCP 80/443 blocked in the **Netcup panel firewall** (separate from the server's own firewall) |
| Sign-in page says "no active workspace assignment" | The owner membership was not created; run **Deploy RoofUs.cmd** again (it re-runs the company bootstrap) |
| `/health` fine but `/ready` fails | Migrations not applied; **Server Logs.cmd**, then **Deploy RoofUs.cmd** |
| Need logs | **Server Logs.cmd** (app, caddy, dex) |
