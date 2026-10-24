# Phase 3D — durable takeoff processing jobs and recovery

October 18, 2026. Implemented in local synthetic development. Production release remains closed; this slice does not supply an extraction provider or field-verified measurements.

## Delivered workflow

The protected Takeoffs workspace now queues the exact saved input instead of asking the web request to perform calculation. Processing jobs show queued, processing, complete/review-required, failed and cancelled states, attempt counts, queue wait, calculation duration and immutable event history. Current jobs refresh automatically while active; explicit refresh is also available. Users can cancel active work and explicitly retry transient failures or expired attempts while attempts remain. A cancelled or permanently failed generation requires an explicit takeoff revision.

Every user command uses If-Match and an idempotency key. Uncertain responses retain their original key, payload and revision in component memory. The dedicated Confirm pending action remains visible even if polling observes that the server already changed state and the original action button disappears. Conflict refresh unlocks the controls after current state is retrieved. Event selection uses a generation guard so a slower history response cannot appear under another job.

Successful calculation publishes review_ready, never reviewed. Existing independent source/quantity review and explicit estimating binding remain required. Original preparer, old versions, source evidence, approved estimate terms and accounting remain intact. This feature does not create an invoice, commitment, payment, posting or provider effect.

## Durable identity, data and state

Migration 013 adds three tenant/entity forced-RLS tables: takeoff_task, append-only takeoff_task_event and command takeoff_task_receipt. Readiness now checks 43 forced-RLS tables. Composite foreign keys retain canonical takeoff/branch/version lineage. There is one durable identity per takeoff input revision and at most one queued/processing task per takeoff. Task inputs pin the full immutable takeoff snapshot and hash, input version/revision, private source version/hash and exact engine (takeoff-v1 or takeoff-v2).

Public task/history responses omit raw pinned snapshots, lease tokens, completed lease tokens and result payloads. The existing protected takeoff result and reviewed handoff remain the quantity interfaces. The durable internal evidence is retained for coherent recovery and integrity checks.

States progress queued → processing → succeeded or failed. Active work can become cancelled. Recoverable failed work or an expired processing attempt can explicitly return to queued. A worker may reclaim an expired lease directly. Every claim/reclaim increments a bounded attempt counter; three is the maximum for that input generation. Failed final attempts cannot silently restart. Retrying transient processing does not increment or alter the parent takeoff input revision.

The default lease is 30 seconds (trusted worker range 1–300 seconds). Calculation timeout defaults to 10 seconds (trusted range 1–30000 milliseconds). Lease UUIDs fence all old attempts. A successful duplicate completion with the same completed lease confirms the original publication without adding versions, events or receipts. Cancellation, explicit input revision, stale lease and changed source/state cannot publish into a newer generation.

## Worker and authorization contract

Human enqueue/retry requires takeoffs:process. Cancellation requires takeoffs:cancel-processing. Both also require the existing takeoff/job/property/document read dependencies and an actual current identity membership UUID. Worker execution requires a separately provisioned membership with takeoffs:work plus those read dependencies. Ordinary operatingGrants deliberately do not include takeoffs:work. Workers are not granted human processing, review or estimating approval authority.

Current worker membership, original requestor membership, branch access, takeoff generation and source eligibility are checked at processing boundaries. Membership rows remain share-locked through the publication transaction, serializing permission revocation with the checked effect. Migration 014 supplies a narrowly scoped SECURITY DEFINER row-lock helper because the runtime intentionally has no identity UPDATE permission. Its fixed search path, explicit tenant/entity predicate, revoked public execution and lack of mutation preserve that restriction. The scoped runtime does not receive identity administration rights.

The final transaction locks takeoff before task, then current job/document evidence. It rechecks database lease time after potentially blocking source preflight and before publishing. Source preflight serializes with document replacement/retirement and job archival; private scanner approval remains mandatory. Parent result, process version/receipt, task result and event commit atomically. A failed history write rolls all of them back, leaving the exact lease available for confirmation/retry while valid.

Actual calculation runs the existing bounded arithmetic in a Node worker thread outside database transactions. The module is fixed, receives only pinned arithmetic input, inherits no environment or execution arguments, and terminates after completion or timeout. HTTP accepts no arbitrary output, module, lease token or observer hook. The internal afterCompute test observer exercises deterministic source/cancel/permission races; no route or daemon accepts it.

The standalone runner is services/roof-api/scripts/takeoff-worker.ts (npm run worker:takeoffs). Supply normal runtime database configuration and ROOF_TAKEOFF_WORKER_MEMBER_ID for an explicitly provisioned worker. Production app startup does not provision or start a worker. The local marker-checked preserving preview explicitly provisions its synthetic worker and stops it before closing the pool. Polling is bounded (default one second); workers pull eligible work in their assigned active branches. Lease expiry provides abrupt-crash recovery; transient engine failure requires explicit user retry. No external queue service is required for this supported arithmetic slice.

## Routes

- GET /v1/takeoffs/:id/processing — paginated tasks.
- GET /v1/takeoff-processing/:id and /:id/events — scoped state and paginated events.
- POST /v1/takeoffs/:id/processing — enqueue with takeoff revision.
- POST /v1/takeoff-processing/:id/retry or /cancel — command with task revision.
- POST /v1/takeoff-processing/:id/run — restricted worker execution of the actual fixed engine, empty body only.

The old synchronous /v1/takeoffs/:id/process API remains a compatibility path for existing integrations and historical tests. It refuses to run while a durable task is active. The current UI uses durable processing. Earlier Phase 3A/3B/3C browser scripts describe historical synchronous button flows; verify-durable-processing.mjs supersedes those UI paths while retaining their geometry, binding, review and accounting coverage.

## Coherent recovery

The processing manifest validates pinned input/version/source hashes, exact engine/result reproduction, contiguous event history and latest snapshot, human command receipts and published parent version/receipt linkage. It joins all previous manifests and pg_dump under one exported repeatable-read snapshot. The isolated restore compares the exact processing manifest before changing leases.

Only after comparison, restore orchestration enumerates every restored processing scope (including branches outside the exporting operator's scope) on the marker-verified restore database and appends recover events that clear all restored lease tokens. Attempts remain consumed: remaining work becomes queued, exhausted work fails. Parent takeoffs are unchanged. Sessions and recipient links are invalidated as before. Workers must remain stopped until recovery/fencing completes. The recovery fixture proves that an unexpired pre-backup lease cannot finalize after restore and a fresh second attempt can succeed.

## Verification and practical limits

Evidence is recorded in phase3d-verification.json, phase3d-browser-verification.json, phase3d-restore-verification.json, phase3d-preview-preservation.json and phase3d-processing-metrics.json. Focused checks include actual child process exit after lease commit, parallel claims, duplicate thread completions, expiry during a blocked source lock, membership-revocation serialization, cancellation/revision/source races, real timeout, three-attempt exhaustion, atomic history rollback, scope/worker separation and restricted helper privileges.

The bounded throughput sample measures six real supported calculations with concurrency two, retaining queue and calculation timings. It is a local synthetic observation, not a production turnaround guarantee or external extraction benchmark. Calculation timing includes worker startup and IPC. Real throughput depends on inputs, hardware, database contention and worker capacity; no SLA is asserted.

Automatic extraction, OCR, PDF roof reconstruction, roof topology inference, multi-level overlap, field verification, production identity/scanner/storage acceptance, company authority/legal policies and full pilot real-data acceptance remain open. Existing admin/admin login is synthetic preview only. Next proposed slice: Phase 3E — controlled extraction adapter contract and accuracy fixtures; no provider should be activated without its supported-format, accuracy, private-data and failure contracts.
