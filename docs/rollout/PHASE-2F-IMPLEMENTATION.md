# Phase 2F — accepted-contract and controlled job-conversion foundation

Delivered October 17, 2026 in synthetic development under the approved Phase 2F scope. This completes the implemented Phase 2A–2F development foundations. It does not release Phase 2, establish a live legally accepted contract or authorize production conversion. External identity/scanning, live provider/company contract policies and complete pilot acceptance remain open.

## Evidence and acceptance

Open `/workspace` → Contracts. Record one exact current executed synthetic delivery revision. The service verifies the retained delivery version/hash, artifact bytes, typed recipient/consent, execution timestamps, HMAC event and provider receipt, prepared proposal version/hash and approved estimate version/hash. Customer/property lineage and revisions must still match. Declined, expired, withdrawn, revoked, stale and unexecuted sources cannot enter acceptance. A timely execution can be reviewed after its link expiry; revocation before acceptance/conversion blocks further progress.

The record freezes the executed customer terms plus a distinct planned operational budget derived from the exact approved estimate. Price and tax reconcile to signed artifact cents; line costs, categories, base quantities, waste, assumptions and inspection limitations remain retained. The fixture reproduces $1,488.44 contract price and $1,100.00 planned cost. The budget is labeled baseline_planned, with financialEffect none. It is not an actual cost, purchase commitment, invoice, revenue or payment.

Workflow is recorded → accepted for synthetic conversion → converted; unconverted records can be voided with a reason. A different permitted user accepts the evidence with review notes, explicit synthetic acknowledgment and exact artifact/handoff hashes. Contract mode is permanently synthetic and legalAccepted is false. No edit endpoint replaces original terms or budget. Voiding preserves earlier acceptance/evidence; converted contracts require a later separate controlled change order.

Uniqueness constraints allow one nonvoid base contract per lead, one record per delivery and prepared proposal revision, and one conversion per contract/job. Voided evidence remains reserved; replacement requires a newly prepared/executed source revision. Repeated attempts cannot turn an alternate delivery of the same prepared terms into another base contract/job.

## Job conversion

Conversion requires contracts:convert and explicit operator review. Choose one method:

- Create a new canonical draft with explicit job number/name and contracts' exact customer/property/branch. jobs:create is required. A normal canonical create audit is recorded in the same transaction.
- Explicitly link a selected existing draft with its reviewed job ID/revision. jobs:link-contract is required. Entity, branch, customer and property must match exactly, state must be draft, and the job must not already have a contract conversion. Its fields/revision are retained; no name-based matching occurs.

Job insertion or link, immutable conversion/budget snapshot, contract state/history and idempotency receipt commit atomically. Stale reviews, duplicate numbers, conflicting conversions or failed history writes roll back the whole command. Database foreign keys retain converted job lineage, preventing later reassignment to another customer/property/branch. Operational job-name/state edits remain separate; they do not rewrite the captured conversion snapshot or original baseline.

Converted contract detail opens the linked job. The job workspace displays its retained contract and planned budget alongside existing job details and private documents. The panel requires the complete commercial read permission set. Users who can access jobs but lack commercial evidence permissions retain job editing/document access without triggering a handoff request or workspace reload.

## Explicit synthetic boundary

Contract commands require both explicit syntheticConversions configuration and a synthetic verifier, plus a whitelisted database name with the matching PostgreSQL comment marker. Recognized targets are the preserved roof_phase1a_test preview, isolated roof_phase2a_test and roof_phase2a_restore. Standard production startup does not enable this option or construct a verifier. The preview injects its already configured synthetic adapter; no network send occurs during acceptance/conversion.

This gate is tested with an unrecognized comment marker and a rejecting evidence verifier. A test signature cannot be silently upgraded to accepted live evidence. No real company imports, legal execution, financial postings, purchasing commitments or external effects are created by conversion.

## API and storage

Migration 010 adds forced-RLS contract, contract_version, contract_conversion and contract_receipt, bringing readiness to 37 scoped tables. Composite foreign keys bind delivery/proposal/job lineage; runtime grants cannot update/delete versions, conversions or receipts. Successful commands append hashed complete snapshots and receipts; immutable conversion snapshots capture the exact accepted revision, job revision, handoff and canonical create audit where applicable.

Routes:

- GET `/v1/contracts`, `/:id`, `/:id/versions`.
- POST `/v1/contracts` to record evidence; POST `/:id/accept`, `/:id/convert`, `/:id/void`.
- GET `/v1/jobs/:id/contract-handoff` for scoped retained job evidence.

Internal reads require contracts:read, jobs:read, deliveries:read, proposals:read, estimates:read, inspections:read, customers:read and properties:read. Commands add contracts:create/accept/convert/void; conversion also checks the method's job action. Export adds contracts:export. Cookies/CSRF, current permissions/branch visibility, bounded strict fields, positive If-Match and Idempotency-Key follow existing conventions. Replay rechecks job action authority and visibility. Lists and histories are paginated. UI pending commands remain memory-only, lock uncertain inputs and retry only the original action/body/key.

## Recovery and verification

Coherent exported-snapshot recovery now includes contracts, histories, conversions and receipts alongside canonical jobs/audits, delivery artifacts/provider journal, proposals, estimates, inspections, CRM and private documents. Integrity checks reproduce source hashes, exact budget/price handoffs, contiguous versions, current/latest equivalence, receipt linkage, conversion/job lineage and canonical creation audit linkage. Historical validation does not rewrite evidence when sources later change or access is revoked. Restored bearer sessions and recipient capabilities remain invalidated.

The recovery fixture restored one converted contract with three revisions and one canonical draft job handoff, reproduced the frozen baseline and replayed the original conversion without creating another job. Existing pending delivery recovery still passes. See [summary](phase2f-verification.json), [browser report](phase2f-browser-verification.json), [coherent restore](phase2f-restore-verification.json), [preservation](phase2f-preview-preservation.json), [preview login](phase2f-preview-login.json) and [public build scan](phase2f-public-build-scan.json).

Final verification: 53 API tests, 28 existing application tests and 14 actual Chrome checks passed; build 1606 modules with the contract workspace loaded separately. Coverage includes independent acceptance, invalid sources, marker/verifier gates, exact prices/budgets, current scoped replay, concurrent conversion, existing-job revision/compatibility, duplicate numbers, full rollback, source changes after acceptance, voided history, missing/corrupt receipt detection and immutable lineage.

Browser coverage includes dropped record/accept/convert responses, one-job confirmation, retained job handoff after operational edits, restart, mobile layout, explicit stale existing-job review then successful link, revoked source/void, search/filters, authority removal, job-access compatibility with partial commercial permissions, branch reassignment, session expiry and accounting availability. The fixture explicitly reviews existing CRM duplicate candidates when preparing additional synthetic leads.

A fresh independent reviewer identified one permission regression in the job handoff panel. Gating it on the full endpoint dependency set fixed the issue; the reviewer confirmed the correction and reported no other material findings. The browser regression proves that partial commercial permissions leave job editing and documents available.

The preview received additive migration 010 without reset or inserted business examples. All pre-update canonical jobs/audits, document bytes/history, CRM, inspections, estimates, proposals and delivery/provider records have matching hashes/counts. Admin/admin login, contract creation readiness gate, existing customer/job retention, logout and Financials passed. Accounting remains at `/demo`; QuickBooks/AccuLynx remain company systems until accepted migration/cutover.

Next proposed development increment: [Phase 3A takeoff intake and reviewed measurements](PHASE-3A-NEXT-SLICE.md). Full Phase 2 pilot/business release gates remain open despite completed synthetic foundations.
