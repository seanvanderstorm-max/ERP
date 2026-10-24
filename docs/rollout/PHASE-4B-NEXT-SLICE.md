# Phase 4B — controlled purchase authorization and supplier issuance foundation

Implemented in synthetic development; not released. See [execution ledger](PHASE-4B-EXECUTION-LEDGER.md) and [verification](phase4b-verification.json). The original slice contract follows. Preserve Phase 4A's prepared versions, explicit vendor/job/source selection and independent review.

Introduce a separate purchase-authorization decision tied to the exact prepared version, operator authority and explicit limits. Separate internal preparation from external supplier issuance and retained commitment status. Define provider-neutral adapter contracts, stable order identity, durable outbox, timeout/uncertainty reconciliation, cancellation boundaries and delivery receipts before enabling any supplier connector. Changes after authorization require explicit revisions and reauthorization.

Use labeled synthetic adapters in isolated fixtures to prove lost-response recovery, duplicate prevention, authority revocation and historical document/receipt integrity. Production remains unconfigured until supplier/API access, accepted terms, issuance permissions and operating policy are available. Do not fabricate supplier acceptance.

Keep material receipt, inventory valuation, bills/AP, payments, tax decisions and QuickBooks posting separate from purchase authorization/issuance. Any future commitment report must distinguish planned draft, internally authorized, sent, acknowledged and cancelled amounts without creating financial postings. Later supplier item/package conversions need explicit rounding, source provenance and reviewed price/quantity variance.

Retain provider-neutral identity and the deferred P3F real provider/source qualification gates. Preserve prior operational records and accounting throughout the rollout.
