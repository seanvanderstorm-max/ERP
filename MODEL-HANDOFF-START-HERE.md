# Current RoofUs developer setup

[Download the P12CU source archive](https://github.com/seanvanderstorm-max/ERP/raw/refs/heads/main/RoofUs-Source-P12CU-2026-12-12.zip) and extract it into a new folder. **Run the commands inside the extracted RoofUs folder.** The loose repository files predate P12CU.

# RoofUs developer handoff · P12CU

**December 12, 2026** · [Live sign-in](https://erp.seanharris.net/workspace) · [Hosted demo](https://erp.seanharris.net/demo) · Release history inside the ZIP at `docs/rollout/PHASE-12CU-RELEASE-HISTORY.md`

Use a new directory for this checkout or ZIP. Mixing it with P9BRN can leave old modules and compiled tests behind. Start at the top-level `package.json`. GitHub's Download ZIP adds a folder above the source. Node 24 and npm are required. These steps were checked on Windows using Node 24.21.0 and npm 11.19.0.

## 1. Start with the web app

```sh
node --version
npm --version
npm ci
npm run dev
```

Open the address Vite prints. Without a proxy, opening the root takes you to `/demo`. You can also open `/pilot-history-verifier` locally. Both work without signing in. The protected `/workspace` and recipient `/sign` routes need an API.

Stop Vite with Ctrl+C. Run `npm run check` at the root to build both packages and run the client tests. This command replaces the API's generated node_modules from its own lockfile. It does not connect to a database. Use `npm run preview` to inspect the compiled demo.

## 2. Open a protected workspace

For an existing hosted account, use the live sign-in link above. For a local Windows installation, start Docker Desktop with Linux containers, then open **Run RoofUs Locally.cmd** from the project root. Choose an email, display name and a unique local password. The launcher waits for the identity provider, API, migrations, company bootstrap and readiness before opening [the local workspace](http://127.0.0.1:8787/workspace). Keep ports 5556 and 8787 free. Preserve `deploy/.local` and the Docker volumes across restarts. Stop the local stack from the root with

```sh
docker compose -f deploy/compose.local.yaml --env-file deploy/.local/local.env down
```

The local launcher and its error handling were checked with test doubles. A full Docker Desktop startup still needs verification on a Docker host. The database and signed-in browser checks below run independently of Docker and the hosted service.

## 3. Test the API against disposable PostgreSQL

These checks reset a **synthetic test database**. Use a fresh development folder and a terminal without production environment variables. Never copy live credentials or company files into the project. Run `npm run check` first. Port 55439 must be free on first setup.

**Windows, PowerShell 7.** The first command inside the API folder downloads and verifies a pinned portable PostgreSQL archive.

```powershell
cd services/roof-api
./scripts/setup-local-postgres.ps1
node --env-file=.local/development.env scripts/prepare-isolated-tests.mjs
cd ../..
```

**Linux or macOS.** Use a non-root account with PostgreSQL 16+ installed. Set PGBIN to its bin directory if detection fails.

```sh
cd services/roof-api
bash scripts/setup-local-postgres.sh init
node --env-file=.local/development.env scripts/prepare-isolated-tests.mjs
cd ../..
```

**From the project root**, run these sequentially. Playwright downloads its own Chromium headless shell. Linux systems may also need browser OS libraries.

```sh
npm run check:database
npx playwright install chromium --only-shell
npm run check:browser
```

The database check runs ten suites covering static file serving, migrations, bootstrap, identity, scanner handling and pilot controls. The browser check runs the signed-in P12CU workflow with a local test issuer and synthetic data. The larger historical API suite is separate. Avoid running it concurrently against the same fixture.

Stop the test database with `./services/roof-api/scripts/local-postgres.ps1 stop` on Windows or `bash services/roof-api/scripts/setup-local-postgres.sh stop` on Linux/macOS. Use `start` instead of `stop` to resume it. Do not initialize an existing cluster again.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| npm cannot find package.json | Open the folder containing both this guide and package.json. |
| PowerShell blocks npm.ps1 | Use npm.cmd and npx.cmd from a Windows terminal. |
| Blank page or React initialization error | Use this revision in a fresh folder, run npm ci, restart Vite and reload. |
| Workspace unavailable or HTML returned from /auth/session | Use /demo on Vite alone. Use the protected server for sign-in. |
| Missing module or TypeScript errors | Run npm run check from the root. Installing only the web dependencies leaves the API dependencies missing. |
| Missing .local/test.env | Run the database preparation step after PostgreSQL starts. This file is generated locally. |
| Browser executable missing | Install Chromium as above or set ROOF_CHROME to an existing local Chrome executable. |
| Migration checksum drift | Preserve the supplied SQL bytes. Stop and compare the affected migration against the source. Never change applied checksums to suppress the error. |
| Large bundle advisory | Check the exit code. Vite can complete the build with a size warning. |

If an error persists, share the operating system, Node and npm versions, exact command, first error and the page URL without query parameters. Remove passwords, tokens, database URLs and customer information.

## Source map

- `src`, `public`, `tests` contain the React client, assets and web tests.
- `services/roof-api` holds the TypeScript service, migrations, scripts and database tests. The root db folder is reference material.
- `deploy` contains the Docker templates and local launcher. Remote maintenance commands are for the authorized operator only.
- `docs` contains product documentation and historical records. This developer package excludes the owner's private closeout evidence and original production state.

The live application remains on P12CU. Developer setup fixes in this handoff do not authorize real company data, external integrations or accounting cutover.

