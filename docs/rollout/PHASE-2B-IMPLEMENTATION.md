# Phase 2B — inspection foundation delivery

October 17, 2026. Implemented and verified in synthetic development. Phase 2 remains unreleased; estimating, proposals, signatures and accepted job conversion follow separately. The accounting demo remains available at `/demo`; protected inspections are in `/workspace` → **Inspections**.

## Delivered workflow

Qualify a lead in Leads, then schedule an inspection against that lead's existing customer, property and branch. Assign an active inspector with `inspections:read` and `inspections:update` in that branch. The title, appointment, inspector, findings and notes can change through revisioned commands; originating lead/customer/property/branch links cannot be silently replaced. Inspections do not change the source lead or create jobs/accounting effects.

Appointments retain an absolute UTC instant and explicit IANA timezone. The interface converts the selected wall time using that zone, rejects skipped clock times and requires an explicit earlier/later choice for repeated clock times. Observed dates stay date-only values. Changing the displayed appointment zone is an explicit scheduling edit.

Each inspection captures a frozen checklist revision. Administrators can change labels/items/required flags for future inspections; previous inspections and history retain their original checklist. Defaults cover roof covering, visible condition, drainage/penetrations and site access. Unknown, observed, not observed and not applicable are distinct answers.

Findings separately record observed covering/condition, observations, customer statements, access constraints, measurement limitations and internal notes. Measurements retain names, numeric quantities, units, estimated/field-verified basis and verification methods. Field-verified entries require a method note. No geometry, insurer decision, legal/safety certification, pricing or takeoff is invented.

States: **scheduled → in progress → completed**, with explicit cancellation and reopening. Completion needs an observed date, written findings, review notes/outcome and resolved required checklist items. Required not-observed/not-applicable answers need an explanation. Ready-for-estimating additionally needs observed covering and condition. Other outcomes are needs-follow-up and unable-to-inspect. Completion is an internal evidence review, not an approved estimate or safety certification.

Completed/cancelled inspections reject ordinary edits. Reopening requires a reason, returns the record to in progress and clears its current review disposition; immutable history retains the earlier completed findings and media snapshot. Cancellation also requires a reason. Every accepted command saves the current record, before/after history and idempotent receipt atomically. Competing revisions require refresh/review; uncertain retries retain the original envelope.

## Private inspection evidence

Migration 005 extends the existing document store with an explicit inspection FK and a database constraint requiring exactly one owner: job or inspection. No placeholder job owns field evidence. Existing job files keep their ownership and upload receipt hashes.

The same immutable version/content store, signature/extension checks, 5 MiB bound, optional scanner seam, default quarantine, controlled attachment downloads and retained retirement apply. Inspection evidence requires document grants plus inspection read access; uploads/retirement also require inspection update access. The HTTP boundary checks these grants and cookie CSRF before buffering uploads.

Media changes and completion lock the inspection row. Thus completion either captures a committed upload's version/checksum/scan metadata, or closes first and blocks that new upload. Closed evidence cannot be replaced or retired until explicitly reopened. A committed upload with a lost response can still replay its exact receipt after closure under current access; it creates no new evidence. Completion does not approve quarantined files for download.

## API and permissions

| Route | Contract |
|---|---|
| `GET /v1/inspections` | Assigned-branch list, cursor `afterId`, limit 1–100 |
| `POST /v1/inspections` | Capture from a qualified visible lead; current lead read access required |
| `GET /v1/inspections/:id` | Current scoped inspection |
| `PATCH /v1/inspections/:id` | Edit open inspection findings/schedule/assignment |
| `POST /v1/inspections/:id/complete` | Review evidence and freeze completed snapshot |
| `POST /v1/inspections/:id/reopen` | Explicit reason; closed record returns to in progress |
| `POST /v1/inspections/:id/cancel` | Explicit reason; open record becomes cancelled |
| `GET /v1/inspections/:id/history` | Revision history with `afterRevision`/`limit` pagination |
| `GET /v1/inspections/inspectors` | Active permitted inspectors intersecting current branches |
| `GET/PATCH /v1/inspections/checklist` | Current template / revisioned future-template configuration |
| `/v1/inspections/:id/documents` | Existing private-file create/list/version/download/retire contract, explicitly inspection-owned |

All inspection reads require `inspections:read`. Creation, editing, review and checklist administration separately require `inspections:create`, `inspections:update`, `inspections:review` and `inspections:configure`. Recovery export additionally requires `inspections:export`. All inspection mutation commands require `Idempotency-Key`; all except creation require positive `If-Match`. Scope, current grants and object visibility are checked on replay.

Migration `005_inspection_foundation.sql` adds four forced tenant/entity RLS tables: `inspection_checklist`, `inspection`, `inspection_history`, `inspection_receipt`. Composite FKs preserve original lead/customer/property/branch lineage. Runtime history/receipt mutation is denied. Readiness checks 21 scoped tables plus immutable history/receipt privileges.

## Verification and operation

Root tests: **28 passed**; API/real PostgreSQL/recovery tests: **26 passed**; final Chrome acceptance: **20 checks passed**, no page errors. The build passed with 1600 transformed modules. Tests cover DST gaps/repeats, frozen templates, state/completeness rules, exact replay, competing edits, failed-history rollback, owner isolation, private-file quarantine, concurrent media/completion and coherent restoration. Browser checks include uncertain scheduling, findings, review/reopening/cancellation, stale edits, restart, grants/branch/session changes, mobile layout and existing accounting/job-document behavior.

The independent reviewer found the committed-upload replay-after-closure edge case. It was reproduced red, fixed, verified green and re-reviewed with no remaining material findings. See [verification](phase2b-verification.json), [browser checks](phase2b-browser-verification.json), [restore evidence](phase2b-restore-verification.json) and [preview preservation](phase2b-preview-preservation.json).

Tests continue to use only the mandatory isolated `roof_phase2a_test` / `roof_phase2a_restore` pair. The preserved preview remains in `roof_phase1a_test` at `http://127.0.0.1:8787/`, using synthetic-only admin/admin sign-in. Its launcher applies additive migrations and `ON CONFLICT DO NOTHING` defaults without resetting fixtures. The browser suite uses port 8788:

```powershell
# services/roof-api, after the root React build
npm test
$env:ROOF_BROWSER_SYNTHETIC='roof_phase2b_synthetic'
node --env-file=.local/development.env --env-file=.local/test.env tests/browser/verify-inspections.mjs
```

The recovery helper now compares inspection templates, current records, immutable history/receipts and private evidence under the same exported snapshot as canonical/CRM records, document manifests and pg_dump. Restored transient sessions remain invalidated; inspection and document receipts safely replay after restore.

Existing Phase 1 production gates remain open: actual company identity/scanner acceptance, storage/retention operations, pilot policies/roles, controller/operations acceptance and real-data sign-off. No live imports, outbound invitations/messages, provider connections, payments or deployment occurred.
