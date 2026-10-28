# RoofUs — model handoff

Prepared October 22, 2026, America/Chicago. This is a source and evidence handoff, not a live database backup. Start here before interpreting older README headings or verification totals.

## Goal

Build a phased roofing-company ERP with deep accounting controls, using the supplied master plans and design. US/Texas is the first market; QuickBooks and AccuLynx are the incumbent systems, with Sage 50 used as an accounting-complexity benchmark. The sponsor wants help from another model; review this package and the sponsor's actual question before assuming authority to implement or activate anything.

## Current status

- Development has progressed through **Phase 6B — supplier payment shadow ledger** (after 6A supplier payment preparation, 5L supplier opening declarations, 5K JobNimbus read-only extractor, 5J statements using the customer declaration, 5I declared opening balances, 5H customer statements and 5G cash shadow posting). The next phase is proposed in `docs/rollout/rollout-status.json` (`next_slice`).
- The protected operational application is a React UI plus `services/roof-api`, a TypeScript/Fastify/PostgreSQL service with 37 ordered migrations and 113 scoped forced-RLS runtime tables at the last checkpoint.
- The separate public sample accounting demo runs at **https://erp.seanharris.net/demo**. The Netlify root redirects there; `roof.seanharris.net` remains an alias. The sponsor explicitly confirmed **website assets only**, with no hosted operational API yet.
- The protected API/database are local. The previously verified local preview was `http://127.0.0.1:8787/workspace`; its availability is machine/session dependent. The synthetic preview uses the sponsor-requested admin/admin login. That is not production authentication.
- Production financial release remains false. QuickBooks remains authoritative. Actual bank collection/clearance, production ledger cutover, provider sending and customer statements are not established by synthetic tests.

## Completed

The phase records cover shared persistence, provider-neutral OIDC/current permissions, private files and recovery; CRM, inspections, versioned estimates, proposals, controlled synthetic delivery/signature and accepted-contract/job conversion; takeoff intake, bindings, reviewed geometry, durable workers and extraction contracts; purchasing/issuance foundations, receipts/discrepancies/returns, production, field records, closeout, costs and handoff; financial foundation, supplier bills/credits, AP shadow ledger, customer billing, AR shadow ledger, cash preparation and cash shadow posting/reversals.

Provider comparison/benchmark tooling exists; real-source qualification remains deferred. Local synthetic delivery/supplier/test adapters do not establish live provider operation. Each phase distinguishes implementation, development verification, business acceptance and production release.

Phase 5G specifically adds separately reviewed cash posting contracts, immutable receipt recognition and receipt/credit allocation journals, explicit posting commands, dependency-ordered reversals, new-version replacements, source/control tie-outs and coherent recovery. A credit allocation has zero net AR effect because the original credit was already recognized. Existing preparation reservations survive corrections and reversals.

## Validation

The **October 21, 2026 checkpoint** recorded 346 API tests plus 29 application tests, **375 total passing**, eight cash browser workflow groups, coherent restore/replay, a 250-version history scenario, preview preservation and public bundle scanning. Independent review found a source-selector defect, which was fixed and browser-rechecked. Historical failure/recheck logs are retained so they are not confused with the final full passing run.

Authoritative evidence: `docs/rollout/phase5g-verification.json`, browser/restore/preservation/Netlify JSON files and `PHASE-5G-EXECUTION-LEDGER.md`. Latest verified Netlify deploy: `6ad9142ae78035decc16d1a0`. The static REA graph analysis is explicitly **partial** because of resource limits, not a security certification. Packaging does not rerun the application suites; fresh archive integrity and secret checks are reported separately in `PACKAGE-MANIFEST.json` and the adjacent verification report.

## Next steps

1. Read the sponsor's actual request and this handoff.
2. Read `docs/rollout/README.md`, `rollout-status.json`, `DECISIONS-AND-AUTHORITY.md` and the master documents under `reports/`.
3. Inspect the relevant source and latest phase execution/verification evidence. Older standalone README sections and legacy `VERIFICATION.md` do not override the current phase records.
4. For the proposed next phase, read `docs/rollout/PHASE-5H-NEXT-SLICE.md`: customer balance reconciliation and private statement preparation, exact cutoffs, no double-counted credits, unknown openings and independent review. Actual statement delivery is outside that proposed slice.
5. Recreate dependencies and a **new isolated synthetic environment** before running tests. Do not point fixture/reset tools at a business database or the preserved preview. No credentials or existing DB state are supplied in this package.

## Risks/blockers

- Production identity/scanning, company/controller policy acceptance, actual provider access, opening balances, external reconciliation, migration/cutover and pilot sign-off remain open.
- Preserve exact integer-cent arithmetic, immutable accepted evidence, current authorization/branch scopes, independent review, exact hashes, optimistic revisions, atomic history and stable command replay.
- Financial development is synthetic and explicitly gated. Do not infer bank clearance, money movement, tax/legal correctness or production readiness from passing development fixtures.
- `roofing-prospector` is a separate related Python application with its own runbook, migrations and source-reuse context. Its runtime contact/property databases, caches, backups and active collection state are excluded. It is not a hosted component of the ERP.
- Third-party acquired installers, proprietary extracted/decompiled payloads, browser/auth sessions, raw database dumps and tool/dependency caches are excluded. Research conclusions/provenance reports remain included. Consult `PACKAGE-EXCLUSIONS.md` for the boundary.
- Git had no committed baseline at packaging: the workspace was untracked/unborn. This is a file snapshot; no commit/push was created.

## Files/context

| Location | Purpose |
|---|---|
| `reports/ROOF-ERP-START-HERE.md` | Master planning-document entry point |
| `reports/ROOF-ERP-MASTER-BUILD-PROMPT-V2.md` | Detailed master specification |
| `reports/ROOF-ERP-PHASE-EXECUTION-PROMPTS.md` | Phase execution companion |
| `reports/ROOF-ERP-RESEARCH-AND-SOURCE-ASSESSMENT.md` | Research limitations and gaps |
| `docs/rollout/` | Current decisions, phase contracts, execution ledgers and evidence |
| `src/`, `tests/` | React UI, sample ledger and root tests |
| `services/roof-api/src/` | Protected operational API and ordered DB migrations |
| `services/roof-api/tests/` | Integration, browser, recovery and synthetic fixtures |
| `design/roofus/` | Supplied HTML design references and manifests |
| `artifacts/` | Selected research conclusions, phase logs and browser screenshots |
| `handoff-evidence/api/` | Copies of final full API logs, originally in excluded `.local/` |
| `roof-backend/` | Separate earlier calculation/reconstruction backend |
| `roofing-prospector/` | Related independent prospector source and tests |
| `docs/rollout/DEPLOYMENT-POLICY.md` | Sponsor preference to publish verified phase assets to ERP.seanharris.net |
| `PACKAGE-MANIFEST.json` | File inventory, SHA-256 hashes, exclusions and redaction audit |

### Reproduce the frontend

Use Node 24+ and npm. At the extracted project root:

```powershell
npm ci
npm test
npm run build
npm run dev
```

The standalone Vite server is not the operational API. The separate sample route is `/demo`; protected routes require the API.

### Recreate isolated API development on Windows

Read the scripts before running; they download the pinned PostgreSQL runtime and create fresh synthetic credentials/markers under ignored `.local/`. Use an isolated copy rather than overwriting an existing environment.

```powershell
Set-Location services/roof-api
npm ci
./scripts/setup-local-postgres.ps1
node --env-file=.local/development.env scripts/prepare-isolated-tests.mjs
npm run build
npm test
```

The full API suite previously took about 23 minutes and must run serially against its isolated test database. Browser fixtures share that database, so do not run them concurrently with the API suite. Preview uses `roof_phase1a_test`; destructive fixtures require `roof_phase2a_test`. Never substitute the preview database into test env files.

### Suggested opening request to another model

> Please review this RoofUs project as an engineering collaborator. Read MODEL-HANDOFF-START-HERE.md, the master plans, current rollout-status.json and Phase 5G evidence before making recommendations. Distinguish implemented and tested synthetic behavior from production capabilities and proposed Phase 5H work. Inspect the code relevant to my question, identify concrete gaps and tradeoffs, and preserve existing accounting controls and data. Do not assume missing credentials, external services or live financial activation are already configured.

## Update — October 23, 2026

- Phase 5H (customer balance reconciliation and private statement preparation) is implemented and verified on a Linux workspace: 361 API tests pass after independent-review fixes, eight browser workflow groups pass, coherent restore and public bundle scan recorded. See `docs/rollout/PHASE-5H-EXECUTION-LEDGER.md`. The Windows preserved-preview check has not been rerun.
- Phase 5J (statements use the accepted declaration) is implemented and verified on the same Linux workspace: 387 API tests pass after independent-review fixes. See `docs/rollout/PHASE-5J-EXECUTION-LEDGER.md`.
- Phase 5I (declared opening balances) is implemented and verified on the same Linux workspace: 380 API tests pass after independent-review fixes, nine browser checks pass, coherent restore and public scan recorded. See `docs/rollout/PHASE-5I-EXECUTION-LEDGER.md`.
- The project now runs on Linux/macOS as well: `services/roof-api/scripts/setup-local-postgres.sh`, `ROOF_PG_BIN` support in `verify-restore.ts`. The pinned `typescript@7` package has platform binaries; compile with a TypeScript 6 `tsc` elsewhere.
- Hosting package H1 (`deploy/`, `docs/rollout/HOSTING-H1-CONTRACT.md`, `deploy/DEPLOY.md`) is written and config-validated but not yet deployed: Caddy + Dex OIDC + PostgreSQL + the API on the sponsor's Netcup host, DNS move of erp.seanharris.net, laptop launcher `Run RoofUs Locally.cmd`.
- The sponsor intends to create a private GitHub repository for this project; as of this update the workspace is still an untracked snapshot.
