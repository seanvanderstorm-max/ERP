# Phase 2D — internal proposal preparation

Delivered October 17, 2026 in synthetic development under the approved Phase 2D next-slice scope. This increment prepares and retains internal proposals; it does not release Phase 2 or establish an accepted company contract policy.

## Delivered behavior

Open `/workspace` → Proposals. A new proposal requires a currently approved estimate. It pins that exact immutable estimate version ID, revision, hash and full internal snapshot, plus canonical customer/property/lead/branch lineage. Current customer and property names/address/revisions are captured explicitly. Subsequent changes do not alter saved previews. Changed sources produce a warning and block submission/preparation until the draft explicitly refreshes from a currently approved estimate and current customer/property records, with a reason.

Drafts record company/issuer name, included scope, exclusions, an unpriced alternatives decision, payment terms, issue date, validity end date, controlled template and pricing presentation. Required decisions may remain blank while drafting but block review. Record an explicit “None” decision when applicable. Valid dates must fall in 2000–2099, and validity cannot precede issue. The system supplies no legal clauses, company payment policy, tax rules or expiry acceptance behavior.

Two controlled template snapshots, Scope first v1 and Price first v1, determine retained section order/headings. Summary or itemized pricing uses the entire approved estimate. Selected components and repricing are intentionally outside this slice: change/reapprove the estimate for different commercial scope. Itemized net amounts include the estimate's allocated discount; tax stays separate. Net line amounts and line taxes reconcile exactly to approved totals. USD cent strings are preserved without floating point conversion. The independent fixture reproduces $1,488.44 from $1,375.00 net plus $113.44 fixture tax.

The saved customer-facing presentation is an explicit allowlist projection: issuer, title, customer name, property address, dates, scope/exclusions/alternatives/payment terms, template, optional customer line prices and price summary. It excludes internal cost, markup, gross profit, margin, supplier provenance, inspection findings and review identities. React renders user text as text, including HTML-like input. The customer-facing surface is currently an authenticated internal preview, not a public customer portal. Unsaved form changes never appear as saved terms; save a version to update the preview.

## Preparation control

Workflow is draft → in_review → prepared. Submission requires all explicit terms and current sources. Preparation requires proposals:prepare, a user different from the last content/source preparer, review notes and acknowledgment of the exact retained presentation SHA-256. The checkbox records review of the saved preview. Preparation freezes editing. Reasoned return/revise opens a draft while prior versions remain retained.

Actual content/title or source changes assign their actor as preparer. Identical content saves, identical source refreshes and workflow-only actions preserve the actual preparer. This prevents an unchanged refresh from laundering a self-review into an independent review. The synthetic preview's single admin cannot prepare their own authored terms; two permitted users exercise the complete flow in isolated browser verification. Business authority and approval policy still require pilot acceptance.

## API, access and persistence

Migration 007 adds forced-RLS proposal, proposal_version and proposal_receipt tables, bringing the scoped-table readiness count to 27. Composite source/lineage foreign keys bind proposals to retained approved estimate versions. Runtime permissions allow only restricted current-record updates and forbid updating/deleting versions and receipts. Each successful command atomically appends a hashed complete proposal snapshot and idempotency receipt. Failed version writes roll back current state and receipt.

Routes under `/v1/proposals`:

- GET collection, `/templates`, `/:id`, `/:id/versions` and `/:id/preview`.
- POST collection with title, estimateId and sourceRevision.
- PATCH `/:id` with title and complete content.
- POST `/:id/submit`, `/prepare`, `/reject`, `/revise` and `/rebase` for reasoned workflow/source commands.

Read requires proposals:read, estimates:read, inspections:read, customers:read and properties:read, because internal records retain source evidence. Commands add proposals:create/update/submit/prepare as appropriate. Export adds proposals:export. Existing-record mutations require positive If-Match; every mutation requires Idempotency-Key. Unknown fields, unsupported templates, invalid dates, changed payloads under reused keys, stale revisions and frozen edits are rejected. Collection and version history pagination follow estimating conventions. Current branch and action permission checks apply to both initial commands and receipt replay.

The interface holds drafts, sessions and pending command envelopes in memory. Uncertain responses lock inputs and permit only the matching original command retry. Stale commands require refreshing current state. Session/authority changes clear protected views; no proposal draft is persisted in browser storage.

## Verification and recovery

Final evidence: 37 API tests, 28 existing application tests and 14 actual Chrome proposal checks passed, with no browser page errors. Root build compiled 1602 modules. [Verification summary](phase2d-verification.json), [browser report](phase2d-browser-verification.json), [recovery](phase2d-restore-verification.json), [preview preservation](phase2d-preview-preservation.json), [preview login](phase2d-preview-login.json) and [public build scan](phase2d-public-build-scan.json) retain the results.

API tests cover approved-source capture, unresolved terms, exact preview acknowledgment, independent preparation, immutable history, explicit changed customer/estimate refresh, scoped denials/replay, input boundaries, concurrent retries/edits, atomic rollback and missing/corrupt history/receipt detection. Browser tests cover dropped create/preparation responses, template order and safe text rendering, private-field exclusion, source refresh with retained prepared identity, concurrent edits, restart, mobile layout, filters, permission revocation, branch reassignment, expiry and accounting availability.

Coherent exported-snapshot backup/restore now includes proposal/version/receipt manifests. Every retained proposal snapshot hash, source estimate hash/link, presentation regeneration/hash, contiguous history, latest-current equivalence and exact receipt linkage is checked. The recovery fixture restored one proposal with four versions and reproduced its presentations, alongside prior estimate, inspection, CRM, canonical and document evidence. Restore still invalidates transient bearer sessions.

A fresh independent reviewer found one material issue: identical source refresh could overwrite preparer attribution. The fix preserves attribution unless the source actually changes; a regression proves the original author remains denied self-preparation. The reviewer confirmed the fix and reported no remaining material findings.

The retained preview received additive migration 007 without fixture resets. All pre-existing canonical, document bytes/history, CRM, inspection and estimate hashes/counts match their before-migration capture. Admin/admin login, proposal creation gate, logout and Financials passed. No fake business records were inserted into the preserved preview. Accounting remains at `/demo`.

## Remaining scope

No customer-facing delivery, PDF export, public link, signature, acceptance, insurer approval, canonical job conversion, posting, payment or supplier integration is implemented here. Prepared status means internally reviewed preparation, not sent, accepted or legally executed. QuickBooks/AccuLynx remain authoritative company systems until an accepted migration/cutover. External identity/scanning, company terms, retention/operations and real-data acceptance remain open. Next proposal: [Phase 2E controlled delivery and signature foundation](PHASE-2E-NEXT-SLICE.md).
