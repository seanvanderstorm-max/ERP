# Phase 4C — material receipts and delivery discrepancies

October 18, 2026. Implemented for synthetic development under the sponsor's phased rollout. Production release and full company acceptance remain open.

## Delivered workflow

Material receipts is a protected workspace alongside Purchasing. A receiver explicitly selects an acknowledged supplier issuance, captures delivery date/destination and packing-slip reference, records quantities and observations, attaches a private job packing-slip version, and submits for independent review. Sent or uncertain supplier orders cannot establish a physical receipt source. The receipt pins the immutable acknowledgment event, prepared purchase, supplier payload and their hashes; later source changes cannot silently replace that evidence.

Each ordered line has separate usable received, damaged held onsite and physically rejected quantities. **Usable plus damaged held consumes the authorized quantity only after acceptance.** Rejected material consumes zero. Every ordered line is represented, with zero for absent material. Exact decimal arithmetic supports ten fractional places; count/each units require whole quantities. Units must match the order. No package/SKU conversion is guessed.

Partial deliveries leave the remaining order balance available. Marking a delivery complete with remaining quantities records a shortage. Damaged/rejected goods, destination differences, complete-delivery shortages and uncredited exceptions remain open discrepancies. Substitutions, unit mismatches and unexpected items record their description, observed quantity/unit, related ordered line and rejected/held-for-supplier disposition separately; they never receive credit toward an ordered line. The server blocks submission/acceptance if retained quantities exceed the current balance. An operator can retain excess observations in a draft, but must resolve the order or actual disposition before review; quantities are never silently clamped.

A discrepancy requires recorded follow-up and explicit reviewer acknowledgment. Acceptance confirms physical observations and retains open discrepancies; it does not invent supplier agreement, replacement, credit or closure. Current and historical line observations, related exception line labels, delivery context, follow-up and file hashes are visible to the reviewer.

## Review, corrections and concurrency

Drafts progress through in_review to accepted, with immutable versions and command receipts at every step. The acceptor must be a currently permitted member distinct from the latest actual data preparer and acknowledge the exact submitted snapshot hash. No-op saves preserve actual authorship. Current grants, branch access, source and evidence are checked again on commands, including replay. If another accepted receipt changes the submitted balance, the operator must explicitly revise and resubmit even if the proposed quantities still fit.

Accepted observations cannot be edited or voided directly. An explicit correction creates a draft while retaining the old independently accepted version as its effective allocation. Its quantities remain counted until another independent acceptance atomically replaces them. Discarding a pending correction restores the prior accepted contents, reviewer and allocation while preserving correction history. The accepted packing-slip reference remains frozen; reference corrections are explained in observations and evidence. Case-insensitive duplicate active slip references for one supplier issuance are blocked. Only never-accepted drafts/reviews may be voided.

Commands lock the supplier issuance before receipt records, serializing balance decisions across real parallel database connections. Effective allocations are reproduced from immutable accepted snapshots rather than mutable correction drafts. Missing or inconsistent effective history fails closed. Stable idempotency keys, optimistic revisions and atomic version/command writes prevent duplicate receipts and partial updates. Lost-response UI locks input and retries the same original command.

## Private packing-slip evidence

A draft can be saved before file approval. Submission and acceptance require an explicitly selected, current, active, clean private document version belonging to the canonical job. The service checks actual retained bytes against length and SHA-256 and retains filename, type, scan engine/state and version identity. A new document version requires explicit draft selection; quarantine, retirement, wrong-job evidence and stale versions cannot pass review. Accepted historical evidence remains retained even after a later file version or retirement.

The workspace reuses private job uploads and history. Actual production scanning remains unconfigured; isolated tests use a clearly labelled synthetic scanner and PNG fixture. No preview upload is automatically marked clean.

## Storage, API and recovery

Migration 018 adds material_receipt, material_receipt_version and material_receipt_command with forced row-level security: **58 scoped runtime tables** in total. Runtime cannot update/delete immutable versions or command evidence. Readiness verifies isolation and privileges.

Reads:

- GET /v1/material-receipts
- GET /v1/material-receipts/sources
- GET /v1/material-receipts/:id
- GET /v1/material-receipts/:id/versions

Commands:

- POST /v1/material-receipts — create with issueId, sourceRevision and data
- PATCH /v1/material-receipts/:id — draft update
- POST /v1/material-receipts/:id/{submit,accept,reject,revise,discard,void}

Commands require authenticated same-origin CSRF protection and Idempotency-Key; existing-record commands also require If-Match. Acceptance includes reason, exact sha256 and acknowledgeDiscrepancies. Read lists/sources paginate by afterId; versions paginate by afterVersion, with limits of 1–100.

Grants are material-receipts:read/write/submit/accept/void/export, plus the purchasing/commercial/canonical/private-document read dependencies. Export requires material-receipts:export. The coherent PostgreSQL dump/restore now reproduces source acknowledgment/payload, receipt calculations and assessments, all versions/commands, effective accepted allocations and actual private evidence bytes. It validates total retained allocation against the order and compares original/restored manifests before subsequent recovery commands.

A real isolated dump/restore retained an accepted allocation of five units while a correction proposed two. The restored original update command replayed without duplication; a distinct reviewer then accepted the correction, replacing the effective allocation with two. Recovery does not reinterpret a pending correction as an accepted quantity reduction.

## Verification

Fourteen focused tests cover exact quantities, independent review, discrepancy acknowledgment, genuine parallel acceptance, rejected excess, stale balances, pending corrections/discard/replacement, evidence freshness/quarantine, duplicate slips, scope/live permission revocation, malformed inputs, uncredited exceptions, missing/corrupt history, no-op authorship, unacknowledged orders, atomic rollback, immutable privileges and coherent restore.

Seven actual Chrome workflow groups cover clean private evidence selection, a committed save with lost response and exact retry, escaped observations, self-review denial, independent review of a line-only supplier note, acceptance with open discrepancies, mobile/history layout, correction/discard allocation retention and CSRF/logout denial. Independent review identified missing visibility of line observations and linked exception lines. Current review and history now display both; the reviewer confirmed resolution with no remaining finding.

The preserving preview applies only additive migrations and identity grants. Existing business records, private bytes, versions and audit hashes match the pre-migration baseline. No example deliveries or acknowledged orders were inserted. Accounting remains available at /demo. The public build privacy scan checks all 43 files and excludes private configuration, fixture content, source routes and internal rollout records. See machine verification for the final regression totals.

Evidence: [verification](phase4c-verification.json), [browser](phase4c-browser-verification.json), [restore](phase4c-restore-verification.json), [preview](phase4c-preview-login.json), [preservation](phase4c-preview-preservation.json), [public build scan](phase4c-public-build-scan.json).

## Effects and remaining work

Physical acceptance in this slice is operational evidence only: zero stock movements/value, job actual-cost postings, bills/AP, GL entries, payments or QuickBooks synchronization. No external supplier call or actual order occurred. Supplier acknowledgment in verification comes from the isolated Phase 4B synthetic adapter. Preview supplier integration and spending limits remain unconfigured. Company identity/scanner, live supplier terms and authority, deferred P3F real-source qualification, pilot data and production acceptance remain open.

Next proposed development: [Phase 4D — controlled delivery discrepancy resolution and supplier returns](PHASE-4D-NEXT-SLICE.md).
