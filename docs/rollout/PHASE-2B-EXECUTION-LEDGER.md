# Phase 2B execution ledger and inspection contract

October 17, 2026. User authorized the next scoped increment after P2A. Extend the existing protected workflow inline; preserve the accounting demo and preview records. No production deployment, live import, outbound messages or accounting effects.

1. Demonstrate absent inspection HTTP behavior; implement migration 005 and scoped inspection commands/read APIs.
2. Capture immutable lead/customer/property/branch lineage from a qualified lead. Assign an active permitted inspector. Store the scheduled instant plus explicit IANA timezone; reject ambiguous/nonexistent local times in the UI unless the repeated occurrence is explicitly selected.
3. Freeze the selected checklist revision on capture. Draft findings separate observations, customer statements, access constraints and estimated/field-verified measurements. Unknown/not observed/not applicable remain explicit. Verified measurements require a method note.
4. States are scheduled, in_progress, completed and cancelled. Review completion requires an observed date, findings, review notes/outcome and resolved required checklist items (not-observed/not-applicable need explanations). Ready-for-estimate additionally requires observed covering/condition; completion does not certify safety, insurance approval or accurate takeoff. Closed inspections reject ordinary edits. Reopening/cancellation require explicit reasons; reopening returns to in_progress and clears the old review outcome while immutable snapshots retain it.
5. Every change and checklist configuration uses an idempotency key; changes require the current revision. One transaction saves the current record, immutable before/after history and receipt. Completed snapshots include document version/checksum/scan metadata. No silent reassociation or overwriting reviewed evidence.
6. Extend existing private documents with an explicit inspection FK and exactly one owner (job XOR inspection). Reuse immutable versions, bounded content, signature validation, default quarantine, controlled download and audit. Inspection uploads/retirement lock their owner and require editable state, so media cannot change after completion without reopening. No job placeholder owns inspection media.
7. Deliver Inspections navigation, list/filter/search, scheduling, findings/checklist, review/reopen/cancel, immutable history and private evidence UI. Keep drafts/CSRF in memory; preserve retry envelopes and clear private views on session/scope changes.
8. Extend coherent recovery to templates/inspections/history/receipts/media. Test real PostgreSQL concurrency, rollback, scoped denials, replay, completion freeze, restoration and DST conversion; run browser capture/retry/conflict/mobile/restart checks. Use the existing isolated test/restore pair only.
9. Obtain fresh independent review, verify the final integration, update the preview additively, compare existing record hashes and record evidence/next-slice gates.

Default checklist: roof covering, visible condition, drainage/penetrations and site access. Administrators may change labels, required flags and checklist items for future inspections; captured snapshots do not change. New entities need explicit template initialization; the synthetic seed and additive migration initialize only their own entity defaults.

## Completed evidence

- Missing inspection route and inspection-owned media route reproduced red; core/media workflows implemented and verified green.
- Four new forced-RLS tables and exclusive document ownership migrated additively. Current readiness verifies 21 scoped tables.
- Final root suite: 28 passed. API/real PostgreSQL/recovery: 26 passed. Root build passed (1600 modules). Final Chrome acceptance: 20 passed, no page errors. Desktop, reviewed-history and mobile screenshots inspected.
- Tests cover DST gaps/repeats, frozen checklists, findings and measurement basis, review/completeness/state rules, concurrency, failed-history rollback, exact replay, scoped denials, quarantine, owner isolation, media/completion locking and coherent restoration.
- Independent reviewer found upload confirmation blocked after closure. Focused regression reproduced 409 instead of expected 200; fix returned the identical original upload receipt without new history/evidence. New uploads/retirement remain blocked when closed; reviewer confirmed resolution.
- Shared private-document interface extracted without changing archived-job viewing/retirement behavior; dedicated browser regression passed. Existing accounting demo/Financials navigation remains available.
- Preserved preview updated through additive migration only. Canonical/CRM records, private bytes/versions, revisions, receipts and audit hashes match before/after; new owner column normalized to original document fields for comparison. Admin/admin login, Inspections, qualification gate, readiness, logout and accounting access verified without inserting preview business fixtures.
- Public build scan: 34 files, no private fixture/test-identity/database URL matches or source maps. Internal rollout artifacts remain unpublished.
- P2B synthetic development complete; next P2C estimate scope prepared. Full P1/P2 production and pilot gates remain open.

