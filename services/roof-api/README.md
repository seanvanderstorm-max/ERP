# RoofUs API · P12CU

Start with the [current handoff](../../MODEL-HANDOFF-START-HERE.md) for Node 24, test setup and focused checks. SQL migrations run from source. The browser needs a separate build at the project root. The earlier development notes below describe the features as they arrived.

## Historical development notes

Implemented development foundation for synthetic Texas roofing records. The existing public React demo and calculation backend remain separate. See the [accepted implementation plan](../../docs/superpowers/plans/2026-10-16-roof-phase-1a-foundation.md) and [design](../../docs/rollout/PHASE-1A-DESIGN.md).

## Supported behavior

- Real PostgreSQL persistence for scoped organizations, customers, properties and jobs.
- Forced tenant/entity row policies and composite relationships; API branch/action guards.
- Strict payload schemas; stable IDs; string ZIP codes; revision-controlled edits.
- Idempotent, concurrent creation with atomic record/receipt/audit transaction.
- Current object visibility and grants checked before replaying prior command results.
- Restricted runtime role; durable audit append; no runtime audit update/delete grant.
- Permission-filtered snapshot export, application/pool restart, actual database restart, and separate dump/restore/replay verification.
- Injected-auth API tests and actual localhost HTTP smoke check.

P1B now supplies provider-neutral OIDC and persistent sessions, verified against a controlled cryptographic issuer. An actual company identity provider has not been selected or connected. The private-file development foundation is now delivered by P1C below. P1D provides the protected user interface; P2A adds CRM. Production hosting, QuickBooks/AccuLynx connectors, payroll/payments and authoritative accounting remain later work. Standalone startup refuses missing identity configuration; there is no default password or anonymous fallback. See [P1B setup and evidence](../../docs/rollout/PHASE-1B-IMPLEMENTATION.md).

## Runtime and installation

Node 24+; tested on Windows with Node 24.21.0 and portable PostgreSQL 18.6. Dependencies are pinned in the package lockfile. Use PowerShell 7 for local setup scripts.

From this directory:

```powershell
npm ci
./scripts/setup-local-postgres.ps1
node --env-file=.local/development.env scripts/prepare-isolated-tests.mjs
# The full historical suite runs thousands of files. For focused checks see the root guide.
npm test
```

The setup downloads the pinned official EDB Windows archive into ignored `.local/`, extracts only PostgreSQL `bin`, `lib`, and `share`, and initializes a synthetic-only cluster. It creates random SCRAM passwords, listens only on `127.0.0.1:55439`, and creates explicitly marked `roof_phase1a_test` and `roof_phase1a_restore` databases. It does not install a Windows service or change global PATH. If a cluster already exists, setup leaves it alone.

After a previous shutdown:

```powershell
./scripts/local-postgres.ps1 start
npm test
./scripts/local-postgres.ps1 stop
```

The local development env file and admin bootstrap credentials remain under ignored `.local/`. Do not copy them into application source, reports, exports, or logs. `npm test`, `npm migrate`, and seed/export scripts read the generated env file. Explicitly set process environment values take precedence. For an external isolated development instance, set separate `DATABASE_URL` and `MIGRATION_DATABASE_URL` with matching host/database and distinct users.

The integration test helper requires `roof_phase2a_test`, its database comment and `ROOF_TEST_DATABASE=roof_phase2a_synthetic`. The preparation command creates this separate database from the local development configuration. It resets only scoped fixtures in that marked database. It refuses to reset an inferred or unmarked database. The recovery helper is further limited to the workspace loopback cluster and separately marked restore database.

The operational migration expects the explicit `roof_ops_runtime` role to exist. Owner credentials must be able to create the `roof_ops` schema; runtime role must be `NOSUPERUSER NOBYPASSRLS`, not an owner. This development setup supplies both. Do not treat the unexecuted root financial SQL as this package's migration.

The application runtime itself reads only `DATABASE_URL`; it does not require migration-owner credentials. Owner configuration is limited to migration, fixture, and recovery tooling. Readiness verifies the required scoped tables, forced RLS, and runtime-role restrictions rather than merely reporting a reachable database.

## Commands

```powershell
npm run build
npm run migrate
npm run seed:development
npm run export:development
```

`npm start` requires explicit `ROOF_AUTH_ORIGIN`, `ROOF_OIDC_ISSUER` and `ROOF_OIDC_CLIENT_ID` configuration and a reachable migrated runtime database. The callback is exactly `<ROOF_AUTH_ORIGIN>/auth/callback`. Optional `ROOF_OIDC_CLIENT_SECRET` uses client-secret Basic authentication; absence selects a public PKCE client. The server binds loopback and requires a same-origin HTTPS reverse proxy for a future deployment. Tests retain explicit `createApp({pool, authenticate})` injection; the complete cookie boundary uses `createApp({pool, identity})`. Exactly one is required. Do not pass a test adapter to a real-data environment.

The framework exposes `/health`, `/ready`, `/v1/operating-records/scope`, and create/list/get/patch routes for `customers`, `properties`, and `jobs`. Reads and writes require the relevant action grant; the scope endpoint requires `scope:read`. Customer/property access is entity-scoped; jobs additionally require an authorized branch. Export requires `records:export` and access to all entity branches because its audit/receipt population spans the entity.

Creates require `Idempotency-Key`. Edits require positive integer `If-Match`, quoted or unquoted. Unknown fields are rejected rather than stripped. A replay returns the original body with HTTP 200; the first accepted create returns 201. The internal command envelope separately records `replayed`, so response-body identity is preserved. Business-source snapshots do not change when retrying a command.

No customer-disable endpoint is included in this slice's approved field contract. The schema records disabled customers and rejects new dependent work; controlled disable/retention workflows belong to later administration work. Job `draft/ready/archived` states have no financial effect.

## Recovery evidence and safe replay

The suite creates synthetic records, dumps `roof_ops` with `pg_dump`, restores into the isolated `roof_phase2a_restore`, compares scoped manifests/hashes, retries the prior successful create key, and verifies unchanged records/audit plus restricted restored grants. It explicitly replaces only the marked restore target's synthetic `roof_ops` schema during repeated tests. This operation never targets the source database or a company system.

The recovery helper can also be invoked with a **synthetic** JSON case containing `context` and an already accepted `request`:

```powershell
npm run verify:restore -- .local/restore-case.json --replace-synthetic-schema
```

The source request must already be committed in the source test database. The replacement flag permits clearing only the explicitly named, owner-verified, comment-marked restore schema. Without it, a nonempty restore target is refused. There are no provider sends or external effects to replay in this phase. This is evidence for a small development fixture; it does not establish production RPO/RTO or recovery at scale.

## Sources and operational limits

Official setup reference: [PostgreSQL Windows downloads](https://www.postgresql.org/download/windows/), [EDB binary archives](https://www.enterprisedb.com/download-postgresql-binaries). The observed archive SHA-256 is pinned by setup; this is not an independently published vendor signature, and the inspected executable reports unsigned Authenticode status. API/database references: [Fastify TypeScript](https://fastify.dev/docs/latest/Reference/TypeScript/), [node-postgres transactions](https://node-postgres.com/features/transactions).

The trusted boundary is the server-provided authenticator and grant resolver. RLS uses transaction-local settings assigned by trusted server code; possession of the database runtime credentials is not an untrusted end-user API. Parameterized SQL, fixed identifier allowlists, private credentials, and no raw-query endpoint preserve that boundary. External provider acceptance and live-data security review remain Phase 1 gates. P1B session expiry/logout and database grant revocation have synthetic integration evidence.

The restore helper now clears transient login attempts and bearer sessions from the isolated restore target before replay. A fresh login is required after restoration. The source database and its sessions are left intact.

## Phase 1C private documents

The private-document API is implemented in synthetic development with transactional PostgreSQL content, immutable versions, explicit grants, default quarantine, authenticated attachment downloads and retained retirement. No scanner is configured by standalone startup; signature checks do not release files. See [P1C delivery and route contract](../../docs/rollout/PHASE-1C-IMPLEMENTATION.md).

The recovery context now also requires documents:export. The helper uses one exported PostgreSQL snapshot for record/document manifests and pg_dump, verifies actual content checksums, and retains session invalidation on restore. No production storage, external scanning, encryption/offsite recovery or protected browser UI claim is made.

## Phase 1D protected interface

Set ROOF_WEB_ROOT to the absolute built root dist directory to serve the protected interface at /workspace (also the default / entry); /demo remains the separate accounting sample. Login then redirects to /workspace. The API remains loopback and needs a same-origin HTTPS proxy before a real deployment. See [P1D setup, test preview and acceptance](../../docs/rollout/PHASE-1D-IMPLEMENTATION.md). Unknown API/private paths are JSON 404s, not SPA fallback pages.

The retained synthetic preview uses tests/browser/serve-preview.mjs and preserves existing records. API fixture resets are restricted to the separately marked roof_phase2a_test database; npm test requires .local/test.env. The CRM browser test runs on port 8788 while the preview remains on 8787. Production startup never imports test issuers or preview scripts.


## Phase 2A CRM

Leads now support canonical customer/property/branch links, permitted owners, sources, configurable semantic stages, next actions/dates, qualification/loss rules, explicit duplicate review and immutable revision history. All CRM commands are idempotent; edits, notes and configuration also require If-Match. Coherent restore now includes CRM stages/leads/history/receipts and requires leads:read plus leads:export. See [delivery, route contract and isolated test setup](../../docs/rollout/PHASE-2A-IMPLEMENTATION.md).

Prepare the separate marker-verified test/restore databases with `node --env-file=.local/development.env scripts/prepare-isolated-tests.mjs` before `npm test`. Missing test configuration fails; the fixture helper refuses the preserved preview even if process environment overrides the file. The local admin/admin login remains exclusive to the synthetic preview.


## Phase 2B inspections

The protected Inspections workspace now schedules qualified leads with explicit IANA timezones, captures a frozen configurable checklist and structured findings, distinguishes estimated/field-verified measurements, and supports reviewed completion, cancellation and reasoned reopening. Immutable history/receipts preserve every revision; private evidence has an explicit exclusive inspection owner. Completed evidence is frozen until reopened, while committed upload receipts can still confirm lost responses under current access.

See [inspection delivery, routes and verification](../../docs/rollout/PHASE-2B-IMPLEMENTATION.md). Recovery now additionally requires inspections:read and inspections:export and compares inspection records/templates/history/receipts under the coherent exported snapshot. Test databases remain the separate Phase 2A-named pair. Run `ROOF_BROWSER_SYNTHETIC=roof_phase2b_synthetic` with the test env and `tests/browser/verify-inspections.mjs` on port 8788 after building the root UI. The preserved admin/admin preview remains on 8787; existing accounting remains at /demo.

## Phase 2C versioned estimating

The protected Estimates workspace captures a completed ready-for-estimating inspection revision and versions estimate-local assemblies, exact decimal costs/pricing, explicit provenance/tax decisions, independent approval, internal alternatives and reviewed source rebases. Every mutation has an immutable full version and receipt. See [delivery, API/calculation contract and evidence](../../docs/rollout/PHASE-2C-IMPLEMENTATION.md). Recovery now additionally requires estimates:read and estimates:export and verifies contiguous version hashes, calculation reproduction and receipt linkage.

Run the estimating browser suite on isolated port 8788 with ROOF_BROWSER_SYNTHETIC=roof_phase2c_synthetic, both .local/development.env and .local/test.env, and tests/browser/verify-estimates.mjs after building API and root UI. The preserved admin/admin preview remains on 8787. Approval requires a different commercial reviewer; no proposal sends or ledger postings occur.

## Phase 2D proposal preparation

The protected Proposals workspace pins a currently approved estimate version plus current customer/property details, records explicit terms and controlled template v1, and retains an exact customer-facing presentation excluding internal commercial data. Full approved scope and exact cents are preserved. Draft/review/prepared workflow requires independent preparation and acknowledgment of the saved preview hash; changed sources refresh explicitly. See [delivery and routes](../../docs/rollout/PHASE-2D-IMPLEMENTATION.md). No PDF export, send, signature, acceptance, job conversion or accounting posting occurs.

Recovery additionally requires proposals:read and proposals:export plus customer/property and prior source grants. It verifies source hashes/links, presentation reproduction, contiguous history and receipt linkage in the coherent snapshot. Run tests/browser/verify-proposals.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase2d_synthetic and both test/development env files on isolated port 8788 after building root UI and API. Preserved admin/admin preview on 8787 remains separate; fixture resets are forbidden there.

## Phase 2E controlled delivery/signature foundation

The protected Deliveries workspace pins a prepared proposal version and exact escaped HTML artifact, independently authorizes a synthetic delivery and processes its stable outbox effect outside the transaction. The provider-neutral boundary verifies receipts/events; production startup has no adapter. The local adapter uses a durable scoped synthetic provider journal and privately persisted preview signing key. It cannot send email or obtain a real signature. See [delivery contract, routes and evidence](../../docs/rollout/PHASE-2E-IMPLEMENTATION.md).

The /sign portal uses a random fragment capability cleared on load, server-side hash-only links, current expiry/revocation/source checks and explicitly synthetic typed consent. It exposes customer content only. Lost responses and already accepted old callback retries confirm retained receipts; uncertain effects reconcile after closure without creating a new send. No job conversion or accounting posting follows test consent.

Recovery additionally requires deliveries:read/export and prior source grants, compares artifacts/history/receipts/outbox/provider journal coherently, invalidates recipient links and releases interrupted leases. Test browser runner: tests/browser/verify-deliveries.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase2e_synthetic and both development/test env files; port 8788 only. Preserved admin/admin preview stays on 8787, applies additive migrations and explicitly injects its local adapter. Its private signing key file must be retained for preview continuity and is never public.

## Phase 2F accepted-contract and job-conversion foundation

The protected Contracts workspace retains an exact executed synthetic delivery/proposal/estimate source, signed customer terms and a frozen planned cost baseline. Independent acceptance requires artifact/handoff hash acknowledgment. Conversion atomically creates a canonical draft job with audit or explicitly links a compatible reviewed draft ID/revision without altering its fields. Unique contract/job bindings and composite job-lineage foreign keys prevent duplication and reassignment. The job workspace retains its contract handoff alongside existing details/documents. See [contract/API/verification details](../../docs/rollout/PHASE-2F-IMPLEMENTATION.md).

Commands require explicit syntheticConversions configuration, the synthetic evidence verifier and a recognized database name/comment marker; production startup leaves conversion disabled. Legal acceptance remains false. No postings, commitments, invoices, provider effects or live imports follow conversion. Current contract/source/job action authority and branch access apply on replay.

Recovery additionally requires contracts:read/export and jobs:read plus prior source grants. The coherent manifest reproduces evidence/budget hashes and validates conversion, canonical job/audit and receipt linkage. Run tests/browser/verify-contracts.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase2f_synthetic and both development/test env files on isolated port 8788 after building UI/API. The preserving admin/admin preview on 8787 explicitly enables only synthetic conversion; it never resets fixtures or inserts example business records.
## Phase 3A takeoff intake and reviewed quantities

The protected Takeoffs workspace pins a private job document version and canonical job/property lineage, retains declared units/scale/source locator/confidence/limitations, and calculates manual or rectangle/triangle quantities with exact rational arithmetic. Clean-source preflight and separate exact-result review are required before downloading a provenance-rich estimating handoff. Explicit revision clears current results/review and preserves history. Title-only/no-op revisions preserve the actual preparer. No automatic roof extraction, estimate import/repricing, contract change or financial posting occurs. See [API, arithmetic, workflow and limits](../../docs/rollout/PHASE-3A-IMPLEMENTATION.md).

Read routes: `/v1/takeoffs`, `/:id`, `/:id/versions`, `/:id/handoff`. POST create and `/:id/{process,review,revise}` require an idempotency key and existing-record If-Match revision. Read dependencies are takeoffs:read, jobs:read, properties:read and documents:read. Actions require takeoffs:create/update/process/review/export as appropriate. Recovery additionally needs takeoffs:export; takeoff source bytes, calculations, versions and receipts join the coherent dump/restore manifest. Readiness verifies 40 forced-RLS tables.

Run `tests/browser/verify-takeoffs.mjs` with `ROOF_BROWSER_SYNTHETIC=roof_phase3a_synthetic`, both `.local/development.env` and `.local/test.env`, after building UI/API. It uses isolated database fixtures and port 8788. Never run fixture resets on the preserving admin/admin preview at 8787. The preview's missing scanner deliberately keeps uploaded documents quarantined; only isolated synthetic scanner fixtures demonstrate clean-source calculation.


## Phase 3B controlled estimating quantity bindings

Draft estimates can explicitly bind/detach a saved component to an exact independently reviewed takeoff version. The binding retains source/version hashes, selected quantity, unit/scale/waste policy, reviewer and explicit compatible job/inspection/lead association. Converted jobs must belong to the same lead. Ordinary edits cannot forge or override bound quantity fields; unrelated prices and components remain editable. Submit/approve recheck current evidence; approved terms remain unchanged until an explicit revision/rebind. See [workflow, API and limits](../../docs/rollout/PHASE-3B-IMPLEMENTATION.md).

GET /v1/estimates/:id/takeoff-sources is paginated. POST /:id/bind-takeoff and /:id/unbind-takeoff use existing idempotency/If-Match conventions. Both need estimates:update and estimates:bind-takeoff; selection additionally needs takeoffs:read, jobs:read, documents:read and properties:read. Base quantity uses explicit estimating waste; waste-inclusive quantity forces zero additional waste. Migration 012 extends the version action constraint; readiness remains 40 forced-RLS tables. Recovery validates retained takeoff binding evidence and replays binding receipts.

Run tests/browser/verify-quantity-bindings.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase3b_synthetic and both development/test env files after building UI/API; isolated port 8788/test database only. The preserving admin/admin preview remains 8787, without fixture resets or new example business records. Scanner approval remains required; no automatic geometry extraction, contract/job budget change or financial posting occurs.

## Phase 3C declared roof geometry and slope-aware quantities

Takeoff input optionally includes roof-geometry-v1 with a shared drawing/real-distance calibration, ft/in/m real unit, convex plane vertices, explicit uniform rise/run pitch and classified straight features. Plan/surface area and directional plan/slope length use exact rational/integer-square-root rounding, with overlap/degenerate/duplicate and complexity guards. The editor provides coordinate entry, a declared sketch and before/after/history quantities. Clean private source and independent review remain required. Individual geometry quantities use the existing explicit estimating binding seam; old approved terms stay frozen. See [model, arithmetic, limits and evidence](../../docs/rollout/PHASE-3C-IMPLEMENTATION.md).

Absent geometry preserves takeoff-v1 input/output exactly. Present geometry produces takeoff-v2 result/provenance; no schema migration or new permissions are required and readiness remains 40 forced-RLS tables. Roof planes support one plan level, 3–12 convex vertices, up to 20 planes/80 features and 100 combined quantities. Overlapping levels, holes, concave outlines, automatic source tracing/extraction and field verification remain unsupported.

Run tests/browser/verify-roof-geometry.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase3c_synthetic and both development/test env files after building UI/API; isolated port 8788/test database only. Geometry packages and geometry-bound estimates are reproduced in coherent restore. The preserving admin/admin preview remains port 8787 without fixture resets; production scanner acceptance remains open.

## Phase 3D durable processing and recovery

Takeoffs now enqueue exact saved input/source generations, use a separately assigned worker membership and show status, timing, retry/cancel and immutable events. Three fenced lease attempts, current membership/source checks and atomic publication protect independent quantity review. Migrations 013/014 add the durable ledger and scoped membership lock helper; readiness checks 43 forced-RLS tables. Production startup never provisions a worker. Run npm run worker:takeoffs with runtime database configuration and ROOF_TAKEOFF_WORKER_MEMBER_ID for a provisioned takeoffs:work member.

See [workflow, API, recovery, operating limits and evidence](../../docs/rollout/PHASE-3D-IMPLEMENTATION.md). Recovery compares coherent processing evidence before appending events that fence every restored lease. Current browser coverage is tests/browser/verify-durable-processing.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase3d_synthetic and .local/test.env after building UI/API, isolated port 8788 only. It supersedes historical synchronous Phase 3A–3C browser button flows. Preview 8787 preserves records and starts only an explicit synthetic scoped worker. No automatic extraction, field verification, financial effects or production release.

## Phase 3E extraction contracts, candidates and accuracy fixtures

The protected extraction contract reports unavailable by default. Explicit adapters use pinned identities and strict source/page/pixel/geometry/provenance envelopes; durable requests record uncertain effects and recover by lookup only. Candidates remain separate until exact source-comparison adoption creates a new intake revision, followed by processing and independent review. Existing approved estimate terms remain frozen until explicit revision/rebind. Migration015 adds four forced-RLS ledgers (47 scoped tables total). takeoffs:extract is human authority; takeoffs:extract-work is a separate worker grant.

See [contract, workflow, worker, recovery and limits](../../docs/rollout/PHASE-3E-IMPLEMENTATION.md). The explicit startExtractionWorker SDK needs a configured adapter and assigned member; production and preserving-preview startup configure neither. The offline replay collaborator accepts only isolated marked test/restore databases and labelled source hashes. Its accuracy corpus tests scoring/rejection behavior, not real extraction accuracy. Browser runner tests/browser/verify-extraction.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase3e_synthetic with .local/test.env after UI/API builds on isolated port8788. Preview8787 preserves records/admin sign-in and exposes no extraction action. Real provider, private-data, field/company and production/pilot acceptance remain pending.

## Phase 3F provider comparison and local benchmark method

GET /v1/extraction/qualification is a protected read-only research snapshot. The Takeoffs workspace shows reversible provisional priorities: EagleView Measurement Orders for address measurements and HOVER for blueprints. No adapter is configured by this endpoint/view.

The local npm run benchmark:provider -- manifest.json new-report.json evaluates actual local evidence files, frozen independent truth/policy declarations, canonical feature mapping, exact decimal thresholds, negative/unfinished failures and corpus completeness. Reports never qualify or activate a provider. Read [comparison](../../docs/rollout/PHASE-3F-PROVIDER-COMPARISON.md) and [protocol/templates/limits](../../docs/rollout/PHASE-3F-BENCHMARK-PROTOCOL.md). Actual provider access/terms acceptance and real-source benchmarking remain deferred, per the user's direction to use reversible judgment and return later. No database migration or provider credentials are added.

## Phase 4A vendors and purchasing preparation

Protected `/v1/purchasing/vendors` and `/v1/purchasing/orders` support scoped read/history and versioned idempotent commands. Drafts pin current job, vendor and approved estimate revisions; material quantities/costs retain their approved provenance. Submission/preparation revalidate current sources; a separate permitted reviewer acknowledges the exact submitted hash. Explicit revisions reopen frozen drafts. Vendor status and terms are versioned.

Migration 016 adds three forced-RLS ledgers (50 scoped tables total). Purchasing manifests participate in coherent dump/restore. No supplier issuance endpoint, external communication, inventory/AP/GL or QuickBooks effect is implemented. See [workflow, invariants and evidence](../../docs/rollout/PHASE-4A-EXECUTION-LEDGER.md). The isolated browser runner is `tests/browser/verify-purchasing.mjs`, using `ROOF_BROWSER_SYNTHETIC=roof_phase4a_synthetic` and `.local/test.env` after UI/API builds. The preserving preview at port 8787 retains existing records and admin/admin sign-in.

## Phase 4B purchase authorization and controlled supplier issuance

Protected purchasing authorization/issuance endpoints retain the exact prepared version, assigned branch spending limit, distinct authorizer, supplier-facing payload, stable identity, durable queue and immutable status history. Separate worker authority consumes each lease once. Any uncertain or restored pending identity is lookup-only; cancellation is local only before dispatch. Verified transport delivery and supplier acknowledgment are distinct states.

Migration 017 adds five forced-RLS ledgers (55 scoped tables total). Coherent recovery validates supplier manifests and fences pending states including queued snapshots before dispatch and retained records in disabled branches. Preview and production construct no supplier adapter and assign no spending limits. Only explicit isolated synthetic tests enable this phase's adapter; live mode is rejected. No supplier network call, inventory/AP/GL or QuickBooks effect occurs.

See [contract, operating boundaries and evidence](../../docs/rollout/PHASE-4B-EXECUTION-LEDGER.md). Browser runner: `tests/browser/verify-purchase-issuance.mjs`, opt-in `ROOF_BROWSER_SYNTHETIC=roof_phase4b_synthetic` with `.local/test.env`, built UI/API and isolated port 8788. Preserving-preview runner: `tests/browser/verify-issuance-preview.mjs` on port 8787. Future live activation requires provider qualification, actual company authority policy and deployment acceptance.

## Phase 4C material receipts and delivery discrepancies

The protected Material receipts workspace pins acknowledged supplier issuance evidence and records actual delivery, private packing-slip version, usable/damaged/rejected quantities and uncredited exceptions. Independent exact-hash review accepts operational observations while discrepancies remain open. Received plus damaged held consumes authorized quantity; physically rejected goods and uncredited exceptions consume zero. Pending corrections retain the last accepted allocation until independent replacement; discard restores it. Exact ten-place quantities, current source/file gates, serialized balance checks and immutable commands protect partial and concurrent receipts.

Migration 018 adds three forced-RLS ledgers (58 scoped tables total). Reads are /v1/material-receipts, /sources, /:id and /:id/versions. Create, PATCH update and POST /:id/{submit,accept,reject,revise,discard,void} use authentication/CSRF, idempotency and existing-record If-Match. Grants: material-receipts:read/write/submit/accept/void/export plus source/private-document read dependencies; coherent recovery requires read/export and reproduces effective allocations and actual evidence bytes.

See [workflow, semantics, recovery and verification](../../docs/rollout/PHASE-4C-EXECUTION-LEDGER.md). Isolated browser runner tests/browser/verify-material-receipts.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase4c_synthetic with both .local/development.env and .local/test.env after UI/API builds, port 8788. Preserving preview stays 8787 with admin/admin, no fixture reset, no fake deliveries, no supplier adapter or spending assignments, and scanner unconfigured. No inventory/AP/GL, job actual-cost, payment or QuickBooks effect follows acceptance.

## Phase 4D delivery discrepancy resolution and supplier returns

Protected /v1/delivery-resolution cases pin accepted physical receipt discrepancies and separate requested remedy, actual supplier response, authorized/dispatched/supplier-received quantities and independently reviewed resolution. Return quantities are limited to held material; partial resolution remains open. Exact dated private event versions, immutable history, pending effective facts, source reconciliation and separately pinned replacement receipts preserve evidence without changing accepted physical allocations. Concurrent cases cannot reuse usable replacement quantity; later physical corrections must preserve effective case allocations.

Migration 019 adds three forced-RLS ledgers (61 scoped tables total). Read endpoints are the collection, /sources, /:id and /:id/versions. POST create, PATCH update and POST /:id/{submit,accept,reject,reopen,discard,void} require authentication/CSRF, idempotency and existing-record If-Match. Grants: delivery-resolution:read/write/submit/accept/void/export plus existing source/private reads; coherent recovery additionally needs export. Drafts can remain unfinished and recoverable; review needs current clean proof.

See [workflow, invariants, recovery and verification](../../docs/rollout/PHASE-4D-EXECUTION-LEDGER.md). Isolated Chrome runner: tests/browser/verify-delivery-resolution.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase4d_synthetic and development/test env files after UI/API builds, port8788. The preserving preview remains 8787, admin/admin, with no fixture reset or fake return records. Supplier adapter, spending assignments and scanner remain unconfigured. No supplier network send, inventory/AP/GL/credit or QuickBooks effect follows case acceptance.

## Phase 4E production readiness and crew scheduling

The protected Production workspace records branch crews with declared skills, capacity units and explicit IANA availability, plus versioned job work packages, planned working intervals, material/private-document/site prerequisites and evidenced readiness overrides. A different permitted member approves the exact submitted snapshot. Capacity checks serialize concurrent approvals; pending revisions keep the previous effective booking, approved reassignment replaces it atomically, and reviewed cancellation releases it. Crew updates cannot invalidate effective plans. Archived schedules can be cancelled, while new archived-job approval is blocked.

Migration 020 adds three forced-RLS ledgers (64 scoped tables total). Reads: /v1/production, /:id, /:id/versions and /:id/readiness. Create, PATCH update and POST /:id/{submit,approve,reject,revise,discard} require authentication/CSRF, idempotency and existing-record If-Match. Grants: production:read/write/manage-crews/submit/approve/override/export plus source reads. Recovery additionally needs production:export and retains pending revisions/effective reservations and source bytes.

See [contracts, operating limits, source evidence and verification](../../docs/rollout/PHASE-4E-EXECUTION-LEDGER.md). Chrome runner tests/browser/verify-production.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase4e_synthetic and development/test env files after UI/API builds, isolated port8788. Preview stays 8787/admin-admin, preserves records and inserts no crews/plans. Production scanner, live supplier and actual company/pilot gates remain open. No field dispatch/notification, stock allocation, payroll, job actual cost, GL or QuickBooks effect follows approval.

## Phase 4F field execution and daily production records

Protected Field records pin an original approved production version and capture actual daily crew/date/timezone/attendance, work quantities, planned/unplanned material observations, site/weather declarations, blockers and private proof. Historical versions remain available after plan cancellation; source differences need explanation and independent field exception review. Open arrivals stay drafts; future actual events cannot be reviewed. Open blockers remain open after daily acceptance. Pending corrections retain prior effective facts; discard restores them.

Migration 021 adds three forced-RLS ledgers (67 scoped tables total). Reads: /v1/field, /sources, /:id and /:id/versions. Create, PATCH update and POST /:id/{submit,accept,reject,revise,discard,void} require authentication/CSRF, idempotency and existing-record If-Match. Grants: field:read/write/submit/review/review-exceptions/void/export plus existing production/source/private reads; coherent recovery additionally needs export. Unique plan/date/actual-crew identity protects duplicate capture across approved plan versions.

See [actual-fact semantics, review, limits and recovery](../../docs/rollout/PHASE-4F-EXECUTION-LEDGER.md). Chrome runner tests/browser/verify-field.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase4f_synthetic and development/test env files after UI/API builds on isolated port8788. The preserving admin/admin preview stays 8787, inserts no example field records and keeps prior records/accounting. No canonical job/plan state change, inventory movement, payable hours/payroll, job cost/GL/QuickBooks or external notification follows daily acceptance. Production scanner/company/provider/pilot gates remain open.

## Phase 4G production progress, punch lists and closeout review

Protected Progress & closeout separates observed daily quantities from declared measurement targets and reviewed completion. Progress pins approved plan and effective daily versions; punch items retain active owner/location, original blockers and independently reviewed private resolution proof. Closeout checks current scope, once-only daily coverage, stable reviewed source versions and safety/access clearance, with separately evidenced permitted exceptions. No canonical job/financial effect follows acceptance.

Migration 022 adds three forced-RLS tables (70 scoped tables total). Reads: /v1/completion, /sources?jobId, /:id, /:id/versions and /:id/checks. Create, PATCH update and POST /:id/{submit,accept,reject,revise,discard,void} require authentication/CSRF, idempotency and existing-record If-Match. Grants: completion:read/write/submit/review/review-exceptions/void/export plus existing source/private reads. Coherent recovery reproduces calculations/checks from immutable pinned sources and private bytes.

See [behavior, safety checks, recovery and limits](../../docs/rollout/PHASE-4G-EXECUTION-LEDGER.md). Isolated Chrome runner tests/browser/verify-completion.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase4g_synthetic and development/test env files on port8788. Preserving preview stays 8787/admin-admin with no fake progress, punch or closeout records. Accounting screens remain available. No supplier/crew/customer sending, job completion, warranty, inventory, payroll, billing, GL or QuickBooks effect is activated.

## Phase 4H controlled job-cost intake and variance review

Protected Job costs adds private cost documents, partial allocations, internal budget changes and variance reviews. Accepted cost evidence is distinct from operational quantities, authorized commitments and accounting postings. Exact component/quantity/dispute capacity prevents duplicate source consumption; credit direction, original budget lineage, dated changes, independent exception authority and retained corrections protect review. Variance pins effective records automatically, resolves historical issue event state through its declared date, and calculates unmatched commitments per line plus separate tax/charge balances. No overlapping exposure sum, forecast/profit or posted zero balance is invented.

Migration 023 adds three forced-RLS tables (73 scoped tables total). Reads /v1/job-costs, /sources?jobId, /:id, /:id/versions and /:id/checks. Writes create/PATCH plus submit/accept/reject/revise/discard/void require authenticated CSRF, stable command keys and existing-record If-Match. Grants cost:read/write/submit/review/review-exceptions/void/export plus existing source/private reads. Coherent recovery reproduces cost/variance/capacity checks and validates source history plus real private bytes.

See [workflow, controls, recovery and limits](../../docs/rollout/PHASE-4H-EXECUTION-LEDGER.md). Isolated Chrome runner tests/browser/verify-job-costs.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase4h_synthetic and development/test env files on port8788. Preserving preview stays 8787/admin-admin, inserts no cost fixtures and retains accounting. No AP, GL, inventory, payroll, payment, QuickBooks or external sending is activated. Real-company/provider/pilot gates remain open.

## Phase 4I cost reconciliation and accounting handoff preparation

Protected Accounting handoff adds explicit controller matching policies, receipt-bound allocation matching with individually evidenced exceptions, and independently accepted prepared packages with proposed per-line account mappings. Effective reservations prevent duplicate receipt use and duplicate package claims; pending corrections retain accepted capacity and block export. Current operational source versions and private proof are rechecked, including case-only credit lineage and resolved return evidence.

Migration 024 adds three forced-RLS tables (76 scoped tables total). Reads /v1/accounting-handoff, /sources?jobId, /:id, /:id/versions, /:id/checks and private /:id/prepared. Writes create/PATCH plus submit/accept/reject/revise/discard/void require authenticated CSRF, stable command keys and existing-record If-Match. Grants handoff:read/write/submit/review/review-exceptions/void/export plus existing source/private reads. Coherent restore reproduces matching/capacity/package evidence and exact replay.

See [workflow, controls and limits](../../docs/rollout/PHASE-4I-EXECUTION-LEDGER.md). Isolated Chrome runner tests/browser/verify-handoff.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase4i_synthetic and development/test env files on port8788. Preserved preview stays 8787/admin-admin with no handoff fixtures and prior accounting retained. Prepared JSON is private evidence only: no AP, GL, inventory, payroll, payment, QuickBooks or external release is activated.

## Phase 5A financial authority, chart and period foundation

Protected Financial foundation adds entity-wide accounting profiles, locally declared typed charts with explicit operational cost mappings, reviewed monthly period declarations and exact package readiness. Current finance:entity authority and all active entity branches are required. Private authority proof retains the original job owner. QuickBooks stays authoritative; chart validation is local, not a provider import or ledger verification.

Migration 025 adds three forced-RLS tables (79 scoped tables total). Routes /v1/finance-foundation, /sources, /:id, /:id/versions, /:id/checks and private /:id/prepared expose scoped state. Create/PATCH plus submit/accept/reject/revise/discard/void require CSRF, idempotency, revision/hash and independent review. Grants finance:read/entity/write/submit/review/close/reopen/void/export plus existing operational/private reads. Close and reopen need separate controller authority. Future-ended close is blocked. A declared period state is not a reconciled external ledger close.

See [financial controls, readiness, recovery and limits](../../docs/rollout/PHASE-5A-EXECUTION-LEDGER.md). Isolated Chrome runner tests/browser/verify-finance.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase5a_synthetic with development/test env files, port8788. Preserving preview stays 8787/admin-admin with explicit synthetic entity controller scope and no financial fixtures. Prior accounting and records remain. No AP/GL posting, payment, tax, inventory, payroll, QuickBooks write, external close or messaging follows review or private prepared JSON download.

## Phase 5B vendor bills, credits and accounting preparation

Protected Bills & credits adds supplier bill/credit preparation and explicitly reviewed tax-treatment policies. Exact current readiness/source/allocation pins, retained source claims, live supplier state, component cents and independent review protect preparation. Bills retain explicit terms/due dates; credits reverse component/AP directions without application or settlement. Original disputes and unprepared evidence remain separate. Later reviewed partial allocations can extend the same retained source document.

Only explicitly accepted nonrecoverable expense tax treatment and declared accrual preparation are supported. Unconfigured/recoverable tax, cash recognition, wrong AP/control mappings, stale proof, unsupported dates and source changes block review. Exact component previews balance debits and credits and remain proposed/unposted. No payable subledger, GL, tax filing, payment, inventory/payroll, supplier settlement or QuickBooks write follows approval/download.

Migration 026 adds three forced-RLS tables (82 scoped tables total). /v1/payables, /sources, /:id, /:id/versions, /:id/checks and private /:id/prepared use current entity-wide financial authority/all active branch scope. Mutations require CSRF, stable command keys, revisions/hash and independent review. Grants payables:read/write/submit/review/review-tax/void/export plus existing financial/private reads. Recovery reproduces calculations/claims, validates each source ID/hash and real private bytes, retains pending accepted corrections and verifies exact replay.

See [workflow, controls, recovery and limits](../../docs/rollout/PHASE-5B-EXECUTION-LEDGER.md). Isolated Chrome runner tests/browser/verify-payables.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase5b_synthetic, development/test env files and port8788. Preserved preview stays 8787/admin-admin with no payable fixtures and prior accounting/records retained. Real company/provider/tax/posting and pilot gates remain open.
## Phase 5C synthetic shadow ledger

Shadow ledger provides explicit controller posting policies, independently reviewed supplier posting requests, a separate synthetic post action, immutable balanced journals, linked reversals/replacements, account activity, shadow trial balance and AP/source tie-out. Version/hash references and source/job/branch/allocation dimensions remain compact. Corrected or reversed-but-unreplaced current payable versions remain visible as unposted. Missing opening balances and unreconciled statements are explicit.

Migration 027 adds four forced-RLS tables (86 total); journals, versions and command receipts are append-only to the runtime. Protected /v1/shadow-ledger routes and shadow:read/write/submit/review/post/export grants require current entity-wide financial authority. CSRF, revisions, exact hashes, independent review, stable retries, shared mutation admission, unique source/version/target identities and atomic history protect posting. The runtime must opt into ROOF_SHADOW_POSTING=synthetic_only against an actual marked loopback synthetic database. Approval does not post automatically. QuickBooks remains authoritative; no real-company posting, payment, tax filing or connector write is enabled.

See [Phase 5C execution, evidence and limits](../../docs/rollout/PHASE-5C-EXECUTION-LEDGER.md). Isolated Chrome runner tests/browser/verify-shadow.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase5c_synthetic with development/test env files and port8788. The preserved preview is 8787/admin-admin, with zero shadow fixtures and prior records/accounting retained. Coherent recovery reproduces journal/source references and exact replay. Production and controller/pilot acceptance remain open.

## Phase 5D customer billing preparation

Migrations 028–029 add three forced-RLS billing tables and scoped branch locking (89 scoped tables). Protected /v1/customer-billing routes provide policy/authority/invoice/credit records, sources, immutable versions, readiness checks, commands and private prepared exports. billing:read/write/submit/review/void/export supplement current finance, contract/customer/job and private-document permissions. Separate exact-hash review, stable retries and entity serialization protect retained base/tax capacity.

See [implementation and limits](../../docs/rollout/PHASE-5D-EXECUTION-LEDGER.md). The isolated browser runner is tests/browser/verify-billing.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase5d_synthetic and development/test env files. Preview 8787/admin-admin preserves prior records and contains no billing fixtures. QuickBooks remains authoritative; no invoice delivery, AR/shadow posting, cash receipt or application is activated.

## Phase 5E customer AR shadow ledger

Migration 030 adds four separate forced-RLS AR tables (93 total). Protected /v1/ar-shadow routes expose policy/request/reversal/replacement records, exact sources, immutable versions, report/settings and private audit export. ar-shadow:read/write/submit/review/post/export require current financial entity/branch, billing/source and private access. A separate synthetic_customer_ar policy and ROOF_AR_SHADOW_POSTING=synthetic_only on an actual marked loopback synthetic database are required. Approval does not post automatically.

Original invoices precede exact-version linked credits; active posted credits must be reversed before their invoice. Replacements require a retained reversal and new independently accepted version of the same billing source. Retained billing claims and AP journals are unchanged. Reports disclose missing openings, unreconciled movements and unapplied credits. No invoice delivery, receipt/application or QuickBooks write is activated.

See [execution and evidence](../../docs/rollout/PHASE-5E-EXECUTION-LEDGER.md). Isolated Chrome runner tests/browser/verify-ar-shadow.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase5e_synthetic with development/test env files and port8788. Preserved preview 8787/admin-admin has zero AR fixtures. Recovery checks exact historical source/line/command/journal correspondence and original posting replay. Production/controller/provider/pilot acceptance remains open.

## Phase5F receipt and application preparation

Migration031 adds three forced-RLS cash tables (96 total). Protected /v1/cash-preparation routes cover policies, receipt evidence, proposed allocations, current sources/checks, report, immutable versions, commands and private prepared JSON. cash:read/write/submit/review/void/export supplement current entity financial, billing/AR and private grants. Duplicate normalized bank references, independent exact-hash review, stable retries, customer/job proof ownership and retained per-funding/per-invoice claims protect proposals.

Exact active AR source versions are required; historical posted invoice periods need not reopen. Current preparation policy and date must use a declared open period. Pending corrections retain claims and block dependent current export; posting and invoice/billing balances are unchanged. See [execution and evidence](../../docs/rollout/PHASE-5F-EXECUTION-LEDGER.md). Isolated runner tests/browser/verify-cash.mjs uses ROOF_BROWSER_SYNTHETIC=roof_phase5f_synthetic and development/test env files on8788. Preview8787/admin-admin has no cash fixtures. No bank call, collection, clearance, journal, actual application or QuickBooks write is enabled.

Phase 5G adds the protected **Cash shadow ledger**: separate independently reviewed bank/unapplied/AR posting contracts, explicit synthetic posts, exact linked reversals/replacements, zero-net existing-credit transfers and source/control tie-outs. QuickBooks remains authoritative; collection and bank clearance are unverified. See ../../docs/rollout/PHASE-5G-EXECUTION-LEDGER.md for verification and remaining gates.

## Phase 6B supplier payment shadow ledger

`/v1/supplier-payment-shadow` records (`policy` | `entry` | `reversal` | `replacement`, migration 037, grants `disbursement-shadow:read/write/submit/review/post/export`) post accepted 6A payments and applications to a separate synthetic ledger. A policy declares distinct bank (asset/bank), unapplied payments (asset, no control) and A/P (liability/ap) codes plus `bank_to_unapplied` and `unapplied_to_ap_and_credit_transfer` treatments. Posting needs `ROOF_DISBURSEMENT_SHADOW_POSTING=synthetic_only` on the marked loopback database. Applications post only after their exact funding payment version is posted; payments cannot be reversed while funded applications stay active (`DISBURSEMENT_SHADOW_DEPENDENCY`); the AP shadow refuses to reverse a bill or credit journal still referenced by a posted application (`SHADOW_DISBURSEMENT_DEPENDENCY`). Report fields: `bankMovementCreditCents`, `unappliedMovementDebitCents`, `apMovementDebitCents`, `paymentRecognitionCents`, `paymentApplicationCents`, `creditAllocationCents`, `tieOut`. Module in `src/disbursement-shadow/`. Browser runner: `tests/browser/verify-supplier-payment-shadow.mjs` with `ROOF_BROWSER_SYNTHETIC=roof_phase6b_synthetic`.

## Phase 6A supplier payment preparation

`/v1/supplier-payments` records (`policy` | `payment` | `application`, migration 036, grants `disbursements:*`) prepare vendor payments and proposed allocations to accepted bills with an active exact-version AP shadow posting. Payables refuse a correction below accepted claims (`PAYABLE_DISBURSEMENT_CLAIMS`). Module in `src/disbursements/`.

## Phase 5L supplier opening declarations

`/v1/openings` accepts kind `supplier_opening` (lines `bill_open`, `vendor_credit`, `vendor_prepayment` keyed by `vendorId`). AP opening = bills − vendor credits; prepayments separate; overlap guard against `shadow_journal`; one accepted declaration per kind (migration 035). Supplier records need `payables:read` + `shadow:read`.

## Phase 5J statements use the declaration

Statement packets carry an `opening` block pinned to the accepted declaration version and hash; it applies only for a declared customer with the declaration date on or before the cutoff and no retained activity on or before that date. Reads of applied declared figures need `openings:read`. No migration.

## Phase 5I declared opening balances

`/v1/openings` records (`opening_balance`) freeze a declared AR opening per customer at an explicit as-of date with an exact-cent control tie-out. Acceptance needs a matching control, no retained AR/cash shadow activity on or before the as-of date for declared customers, and an independent reviewer on the exact hash; only one declaration may be accepted. Nothing is posted to a ledger and statements do not use it. Migration 034; grants `openings:read/write/review/export`; module in `src/openings/`.

## Phase 5H customer statements (in progress)

`/v1/statements` records (`reconciliation` | `statement`) pin one current customer and a nonfuture cutoff, then freeze a basis computed only from active AR shadow and cash shadow journals on or before that date: activity with per-journal hashes, excluded later lines, invoice allocation rows, credit rows, balances (invoice/credit/receipt recognized, receipt/credit applied, unapplied receipts, unallocated credits, invoice remaining, AR movement) and a control tie (AR movement = invoice remaining − unallocated credits). Credits are counted at recognition only; allocations have zero net AR effect. Source status discloses pending corrections, reversals, pending replacements and invalid dependencies. Records follow draft → in_review → accepted/voided with a separate reviewer, exact hash, If-Match and idempotent commands; a changed ledger rejects submit/accept with STATEMENT_SOURCES_CHANGED. `GET /v1/statements/:id/export` (accepted only) returns the private statement with disclosures. Grants: statements:read/write/review/export, plus ar-shadow:read and cash-shadow:read. Recovery adds `statement_record/version/command` and recomputes every frozen basis from its pinned journals. Browser runner: `tests/browser/verify-statements.mjs` with `ROOF_BROWSER_SYNTHETIC=roof_phase5h_synthetic` (set `ROOF_PLAYWRIGHT`/`ROOF_CHROME` off Windows).

## Running on Linux/macOS

`scripts/setup-local-postgres.sh init|start|stop|status` mirrors the Windows cluster scripts using an installed PostgreSQL 16+ (`PGBIN`). `scripts/verify-restore.ts` honours `ROOF_PG_BIN` and only appends `.exe` on Windows. The pinned `typescript@7` package ships platform binaries; on an unsupported platform compile with a TypeScript 6 `tsc`.

## Hosted bootstrap

`node dist/scripts/bootstrap-company.js company.json` (owner credentials via MIGRATION_DATABASE_URL) creates the tenant, legal entity, branches and the first owner membership idempotently; with Dex static passwords the OIDC subject is derived from the configured `userID` (`dexSubject`). See `../../deploy/`.
