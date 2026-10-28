# RoofUs — roofing operations and accounting

Working first increment for the attached enterprise roofing platform brief. Deployed sample workspace: **https://erp.seanharris.net** (roof.seanharris.net remains an alias). Netlify project: `roof-seanharris` (`05f3598f-1073-445e-95db-b833721d84b6`).

## What works

- Responsive dark command center based on the supplied dashboard design, with interactive revenue/cost charts, a job-cost donut, journal feed, collection scenarios, and close readiness. Desktop, tablet, and mobile layouts preserve the original job workflows and English/Spanish field capture.
- Deterministic USD accounting engine using exact integer cents, explicit approval and completion evidence, immutable state, linked reversals, idempotency, period locks, and command revision checks.
- One complete job workflow: signed contract → deposit → materials/subcontract/labor → approved contract change → accepted completion invoice → deposit application → final receipt → bank reconciliation → trial balance/job P&L → period lock.
- Source-document/journal drill-down, approval previews, CSV trial balance export and JSON evidence export.
- Local planning drafts and saved field drafts; purchase-receipt and supplement-status prototypes. These prototypes do not post to accounting or contact providers.
- Real REA 6.4.0 static inspection of the application's own source, hash-validated evidence, an integration page, and a repeatable pinned CLI runner.

On first visit, the Parker fixture is seeded through accepted completion and invoicing. Use the next-action card to apply its deposit, collect the balance, and reconcile. **Settings → Reset sample workflow** returns to a signed contract with no journal entries so the whole sequence can be demonstrated.

## Critical boundary

This is a **public, synthetic sample-company demonstration**, not a production accounting service. Financial state is reconstructed from commands stored in this browser. No account login, server authorization, transactional database, persistent multi-user concurrency, real attachments, payment rails, payroll provider, bank feed, or production backup is connected. Do not enter real customer, payroll, bank, or other sensitive data.

The local engine's actor/scope guards, revision checks, frozen history, and atomic state publication demonstrate rules; they do not enforce database isolation or secure browser storage. The proposed PostgreSQL migration has **not been executed or tested against PostgreSQL**. The production architecture and acceptance gates are in [docs/README.md](docs/README.md).

The isolated retainage, insurance split, inventory receipts/returns, overpayment, credit memo, FX, reversal, and consolidation fixtures verify numerical behavior; they are not full UI modules or live integrations. Offline drafts are local-only, without server synchronization or conflict resolution. No performance, recovery, penetration-test, compliance, or certification claim is made.

## Run locally

Requires Node.js 22+ (verified with Node 24.21.0) and npm.

```powershell
npm ci
npm test
npm run dev
```

```powershell
npm run build
npm run preview
```

`prebuild` copies the delivery documents and proposed schema to the public directory, validating their local links. Vite builds the site to `dist/`. No environment variables are needed for the demonstration. IBM Plex Sans is bundled locally; no external font or runtime asset service is required.

## REA integration

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/rea/analyze.ps1
```

This executes the pinned official npm package against owned project source and writes `public/rea-evidence.json`. Rerun after source edits and before deployment. The application reads that bounded artifact; the browser cannot run REA, arbitrary commands, or inspect another application. Raw REA evidence remains local under `tools/rea/` and is not published. See [REA-INTEGRATION.md](docs/REA-INTEGRATION.md).

The original `REVERSE-ENGINEERING-NOTES.md` is prior research. Its earlier statement that REA had not run is superseded by this release's actual execution and evidence.

## Validation

`npm test`: **22 passing tests**, including 40 seeded randomized posting/reversal scenarios and 10 explicit numerical fixtures. See [VERIFICATION.md](VERIFICATION.md) for observed browser checks and precise exclusions.

Final main fixture: revenue $32,000; costs $17,000; gross profit $15,000; margin 46.875%; AR and deposit liability $0; AP $12,000; payroll clearing $5,000; cash receipts $32,000. Trial balance debits and credits are each $49,000. Costs remain unpaid, so cash receipts are not net cash profit.

## Deploy

Sponsor preference: publish each completed, verified phase to **https://erp.seanharris.net**. Website assets only are currently authorized; the API/database remain local. The Netlify root opens the sample demo. See [deployment policy](docs/rollout/DEPLOYMENT-POLICY.md).

```powershell
npm test
powershell -NoProfile -ExecutionPolicy Bypass -File tools/rea/analyze.ps1
npm run build
npx netlify deploy --prod --no-build --dir=dist --site=05f3598f-1073-445e-95db-b833721d84b6
```

The project uses a manual Netlify deployment; continuous deployment is not configured. `.netlify/` and environment files are ignored. The domain uses Netlify-managed DNS. Deploy only `dist`, not the repository or raw REA analysis.

## Delivery documents

See [the documentation index](docs/README.md) for discovery assumptions and decisions, persona/role journeys, backlog and acceptance, exact-product competitor research, architecture options, domain/schema, command and integration contracts, posting policies, migration, security/recovery, capacity tests, staffing assumptions, roadmap, and operator/customer instructions.

Production next gate: provision an ACID database and identity provider, implement server-side authorization/transactional command persistence, validate the schema and isolation, then run an agreed pilot and parallel close with the accounting owner.

## Current visual design

The current local interface follows the user-supplied nine-screen design, with the requested RoofUs name centered in the header and search at the top right. The right-side navigation, navy/emerald palette, locally bundled Manrope font, and responsive drawer are documented in [the preserved design reference](design/roofus/README.md). QuickBooks and Beacon views explicitly show that no provider is connected. This update has not been deployed to the public sample site.

## Latest local operational slice

Phase 5B adds controlled supplier bills/credits, explicit tax-treatment review and exact balanced accounting previews under **Bills & credits** in the protected local preview at http://127.0.0.1:8787/workspace (synthetic admin/admin). Original source claims, private proof, existing records and accounting at /demo remain preserved. See [Phase 5B execution and verification](docs/rollout/PHASE-5B-EXECUTION-LEDGER.md). QuickBooks remains authoritative; approval creates no posted AP, GL, payment, supplier credit application or connector write.

Phase 5C adds a separate **Shadow ledger** in the protected local preview at http://127.0.0.1:8787/workspace (synthetic admin/admin): explicit posting policies, independent review, a separate post action, immutable balanced journals, linked corrections, trial balance and AP tie-out. Missing openings and unreconciled shadow movements remain explicit. See [Phase 5C execution and verification](docs/rollout/PHASE-5C-EXECUTION-LEDGER.md). QuickBooks remains authoritative; no production posting, payment or external write was activated.

Phase 5D adds **Customer billing**: explicit billing policies, contract progress authority, partial invoices, linked credits and private balanced AR/revenue/tax preparation. See [Phase 5D execution](docs/rollout/PHASE-5D-EXECUTION-LEDGER.md). QuickBooks remains authoritative; preparation does not deliver, post or collect.

Phase 5E adds **Customer AR ledger** with separately reviewed posting policies, explicit synthetic posting, immutable per-milestone journals, linked corrections, customer activity and AR source tie-out. See [Phase 5E execution](docs/rollout/PHASE-5E-EXECUTION-LEDGER.md). QuickBooks remains authoritative; invoice delivery, cash receipts and credit application remain inactive.

Phase5F adds **Cash preparation**: reviewed bank/AR policies, observed receipt evidence, proposed cash/credit allocations, retained capacity and private exports. See [Phase5F execution](docs/rollout/PHASE-5F-EXECUTION-LEDGER.md). QuickBooks remains authoritative; no collection, bank clearance, posting or actual application is activated.

Phase 5G adds the protected **Cash shadow ledger**: separate independently reviewed bank/unapplied/AR posting contracts, explicit synthetic posts, exact linked reversals/replacements, zero-net existing-credit transfers and source/control tie-outs. QuickBooks remains authoritative; collection and bank clearance are unverified. See docs/rollout/PHASE-5G-EXECUTION-LEDGER.md for verification and remaining gates.

Phase 6A adds the protected **Supplier payments** workspace: reviewed payment policies, observed vendor payments and proposed exact-cent allocations to AP-posted bills, with capacity and claim retention. Nothing is paid, posted, settled or sent. See docs/rollout/PHASE-6A-EXECUTION-LEDGER.md.

Phase 6B adds the protected **Supplier payment ledger**: separately reviewed bank/unapplied-payments/A/P posting policies, explicit synthetic posts of accepted 6A payments (credit bank, debit unapplied payments) and applications (debit the bill's A/P, credit unapplied; vendor-credit funding transfers A/P with zero net effect), exact linked reversals and replacements, and source/control tie-outs. A bill or credit A/P journal cannot be reversed while a posted application still relies on it. No money moves; QuickBooks remains authoritative. See docs/rollout/PHASE-6B-EXECUTION-LEDGER.md.

Phase 5L adds supplier (A/P) opening declarations beside customer ones: open bills, vendor credits and prepayments per vendor with an exact-cent A/P control tie-out and an AP-ledger overlap guard; one accepted declaration per kind. Phase 5K adds a read-only JobNimbus extractor (tools/jobnimbus) that runs on the operator's laptop. See docs/rollout/PHASE-5L-EXECUTION-LEDGER.md and PHASE-5K-JOBNIMBUS-RUNBOOK.md.

Phase 5J makes customer statements show the accepted opening declaration beside retained movement (declared opening + movement = closing AR), pinned by hash and recoverable; still declared only, not posted or delivered. See docs/rollout/PHASE-5J-EXECUTION-LEDGER.md.

Phase 5I adds the protected **Opening balances** workspace: a declaration of the customer receivable openings carried in from QuickBooks (open invoices, unapplied credits and receipts) with an exact-cent control tie-out, one accepted declaration at a time, an overlap guard against retained shadow activity, independent exact-hash review and a private export. It is declared only: nothing is posted, verified, delivered or used by statements. See docs/rollout/PHASE-5I-EXECUTION-LEDGER.md.

Phase 5H (in progress) adds the protected **Customer statements** workspace: per-customer activity at an explicit cutoff combining the AR and cash shadow ledgers, four distinct balances in exact cents with credits counted once, invoice/credit allocation tables, disclosed source corrections/reversals/invalid dependencies, a frozen hashed basis, independent review and a private JSON statement export with disclosures. Nothing is posted, delivered or written to QuickBooks. See docs/rollout/PHASE-5H-EXECUTION-LEDGER.md.

## Hosting (H1)

The protected API, PostgreSQL, HTTPS (Caddy) and sign-in (Dex OIDC) can be hosted on the Netcup server with the files under `deploy/`; see `deploy/DEPLOY.md` (laptop double-click deploy) and `docs/rollout/HOSTING-H1-CONTRACT.md`. `Run RoofUs Locally.cmd` runs the same image on a laptop with Docker Desktop. Hosting does not enable production financial posting.
