# Phase 4D — delivery discrepancy resolution and supplier returns

October 18, 2026. Implemented in synthetic development under the sponsor's phased rollout. Production activation and full pilot/company acceptance remain open.

## Delivered behavior

The protected **Delivery resolution** workspace starts from independently accepted material-receipt evidence. The operator selects one recorded discrepancy, prepares a requested remedy, and records actual supplier responses, return events and resolution evidence separately. Every case pins the original accepted physical receipt version/hash and its supplier/job lineage. Preparing or accepting a case never rewrites that receipt or its accepted allocation.

Supported discrepancies are damaged material, physically rejected goods, shortages declared on a complete delivery, excess observations, substitutions, ambiguous units, unexpected items and destination differences. The case retains the original discrepancy kind, ordered-line/exception identity, target quantity, unit and held quantity. Destination differences use a single count of one. Quantities use the Phase 4C exact ten-place arithmetic; physical count/each units require whole values.

Only material recorded as held onsite is eligible for return: damaged-held quantities or held-for-supplier exceptions. Material rejected on arrival cannot become an onsite return. One nonvoided case per physical receipt/discrepancy identity prevents parallel duplicate return claims against the same observation. Original targets remain frozen; reconciliation does not silently reclassify or resize a historical discrepancy.

The case separates:

1. Requested remedy and follow-up.
2. Actual supplier response with dated private proof, when available.
3. Requested return quantity.
4. Supplier-authorized quantity and authorization proof.
5. Actually dispatched quantity and dispatch proof.
6. Confirmed supplier-received quantity and receipt proof.
7. Resolved discrepancy quantity, explanation and actual resolution proof.

Each quantity is bounded by its prior stage; requested returns cannot exceed held material. Partial resolution remains accepted/open with an explicit remaining quantity. Full resolution is marked resolved only after independent acceptance of the entire target quantity. A request can be independently accepted while the discrepancy remains fully open. A supplier promise, authorization or dispatch alone cannot resolve a return beyond confirmed supplier receipt. Accepted return counters cannot silently decrease; records retain the facts rather than erasing prior requests or physical handoffs.

Actual dates are explicit. Return authorization, dispatch and confirmed receipt follow the delivery and one another. Resolution cannot predate delivery, the relevant return events or actual replacement delivery. References and proof are declarations reviewed by authorized people; the software does not claim that a file automatically verifies a supplier's statement.

## Review, corrections and source reconciliation

States are draft, in_review, accepted, resolved and voided. An actual data preparer cannot independently accept their own evidence. Review requires the exact submitted case hash, current membership/grants/branch access and a reason. No-op saves preserve the actual preparer. An accepted/resolved case must be explicitly reopened before editing. Pending corrections retain the previous effective accepted snapshot; discarding them restores those reviewed facts and status while preserving all intervening history. Never-reviewed drafts can be voided; accepted cases cannot be erased by voiding.

If the physical receipt is subsequently corrected, advancing a case requires an explicit draft source-reconciliation explanation. The service pins the corrected accepted receipt version/hash separately, preserving the original source. A new independent review must acknowledge those reconciled facts. The form keeps the original discrepancy editable even if the corrected receipt no longer contains that discrepancy. Recovery uses the same reconciled evidence as acceptance, including corrected actual dates. This path does not automatically alter original case targets or infer new stock availability.

Current source/job/branch access and original supplier acknowledgment remain required. Supplier instructions are immutable; cases do not modify orders or enqueue external messages. Current accepted physical evidence remains the source of replacement quantity authority.

## Replacement delivery controls

Replacement resolution requires an explicitly selected distinct, independently accepted physical receipt for the same supplier order, job and ordered line, together with documented supplier response/proof and actual resolution proof. Its first independent acceptance must follow the original discrepancy evidence: a delivery already credited before the discrepancy cannot be reused to close a later shortage. Actual replacement delivery cannot occur after the declared resolution date.

The exact accepted replacement version/hash/snapshot is retained. Effective case resolution quantities share the usable received quantity of that replacement line. Commands serialize on the common supplier issuance, preventing two concurrent acceptances from allocating the same usable replacement twice. Pending corrections continue to reserve their last accepted replacement allocation. Independently correcting the replacement receipt cannot reduce its usable quantity below effective reviewed case allocations; the cases must first be explicitly reconciled. No order quantity or replacement spending authority is manufactured; replacement physical receipts still obey Phase 4C's acknowledged order balance.

## Private evidence and protected interface

Each actual event has its own date, reference and selected private job-document version. Drafts can remain incomplete or quarantined and still be backed up. Submission/acceptance require current, active, clean evidence for all selected event proofs. Actual bytes, lengths, hashes, job ownership and immutable version identity are checked through the private-document service. New versions require explicit draft reselection. Accepted history retains original bytes and proof even after subsequent document changes.

The interface shows requested/actual quantities, remaining discrepancy, supplier response, each dated proof/version/hash, source reconciliation, replacement version, independent review, pending effective facts and immutable history. Private uploads reuse the job-file workflow. Lost command responses freeze the form and retry the same idempotency key. Case search/state filtering and mobile history are available. No private records are persisted in browser storage.

## API and persistence

Migration 019 adds three forced-RLS tables: delivery_case, delivery_case_version and delivery_case_command. Readiness now verifies **61 scoped tables**, restricted runtime privileges and immutable version/command protection. The unique active discrepancy identity is retained across physical source corrections. Application commands use current database-owned membership, scoped access, stable command keys, optimistic revisions and atomic history/receipt writes. Supplier issue locking serializes overlapping case/replacement decisions.

Reads:

- GET /v1/delivery-resolution
- GET /v1/delivery-resolution/sources
- GET /v1/delivery-resolution/:id
- GET /v1/delivery-resolution/:id/versions

Commands:

- POST /v1/delivery-resolution — receiptId, sourceRevision, discrepancyKey, data
- PATCH /v1/delivery-resolution/:id — draft data
- POST /v1/delivery-resolution/:id/{submit,accept,reject,reopen,discard,void}

Authentication and same-origin CSRF protection apply. Commands require Idempotency-Key; existing cases require If-Match. Acceptance requires reason and exact sha256. Lists/sources use limit/afterId; version history uses limit/afterVersion with bounded 1–100 pages. Grants are delivery-resolution:read/write/submit/accept/void/export plus existing material-receipt, purchasing/commercial/canonical and private-document read access. Coherent export additionally requires delivery-resolution:export.

## Recovery and verification

Case manifests join the same exported PostgreSQL snapshot as all prior records and the database dump. They reproduce discrepancy identity, normalized quantities, original/reconciled physical sources, replacement proof, private bytes, accepted stage constraints, effective allocations, contiguous immutable history and exact command results. Review constraints apply to accepted versions; legal unfinished drafts remain recoverable. Restored manifests must match before further commands.

Real recovery covers an accepted open request with a pending completed-return correction, original command replay and retained effective open facts. A second real dump/restore covers an unfinished replacement draft lacking resolution proof: backup succeeds while submission remains blocked. Concurrent replacement acceptance uses separate actual PostgreSQL connections; exactly one case can accept a shared one-unit replacement.

Browser verification covers eight workflow groups: accepted discrepancy selection and held limits; lost committed response and exact retry; separate review of an unresolved request; dated private return proof with corrected-source reconciliation; independent full resolution with unchanged physical allocation; mobile/history; reopening/discard; CSRF/logout denial. The test explicitly corrects the physical receipt so the original damaged discrepancy disappears, then completes independent reconciliation from the retained case.

Independent review found four original issues and four follow-ups concerning replacement reuse/version pins, corrected-source reconciliation, date ordering, retained case editing, consistent recovery dates and unfinished-draft recovery. All eight were corrected and rechecked; the reviewer reported no outstanding findings. Regression coverage includes each backend issue and actual Chrome coverage of retained discrepancy editing.

The preserving preview applies additive migration/grants only. Existing records, private document bytes, revisions and audit hashes match the captured Phase 4C baseline. No business fixtures, supplier orders, physical receipts or return cases were inserted into the preview. Prior workspaces and accounting at /demo remain available. All 44 public build files passed the privacy scan. Final test totals are retained in the verification report.

Evidence: [verification](phase4d-verification.json), [browser](phase4d-browser-verification.json), [pending-correction restore](phase4d-restore-verification.json), [preview](phase4d-preview-login.json), [preservation](phase4d-preview-preservation.json), [public build scan](phase4d-public-build-scan.json).

## Effects and remaining gates

This slice records operational evidence only. No actual supplier message/return, inventory movement or value, job actual cost, supplier bill/credit/AP, payment, GL entry or QuickBooks synchronization occurred. Discrepancy closure is not financial settlement or a stock adjustment. Actual warehouse return movements, stock availability changes, cancellation/credit settlement and legal/tax treatment require their accepted contracts. Damaged or uncredited physical items are not automatically converted into usable stock.

The preserving preview has no live supplier adapter, spending assignments or production scanner. Existing identity/scanner, live supplier/authority, deferred P3F provider/real-source qualification and full production/pilot acceptance remain open. The feature is development verified and unreleased for production.

Next proposed development: [Phase 4E — production readiness and crew scheduling](PHASE-4E-NEXT-SLICE.md).
