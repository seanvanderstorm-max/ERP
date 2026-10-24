# Phase 4A — controlled vendors and purchase-order preparation

Implemented and verified in synthetic development; not released. See [execution ledger](PHASE-4A-EXECUTION-LEDGER.md) and [verification](phase4a-verification.json). The following scope is retained as the original slice contract. The sponsor authorized reversible engineering choices and revisiting provider qualification later. P3F vendor access, terms and real-source accuracy acceptance remain explicitly deferred, not waived.

Add scoped durable vendor records and versioned purchase-order drafts linked to canonical jobs and an explicitly selected approved estimate/budget source. Retain supplier identity, delivery destination, item/unit/quantity/cost provenance, needed-by dates and separate tax/charge assumptions. Use exact decimals/cents, current authority, immutable versions and idempotent commands. Freeze reviewed terms and preserve historical approved estimate/source evidence; later changes require explicit revisions.

Support preparation, validation and separate internal review without contacting suppliers, placing orders, changing inventory, creating AP/GL entries or silently syncing QuickBooks. External issuance and commitment/accounting effects require later explicit contracts and accepted authority rules. Include protected desktop/mobile UI, scope/replay/rollback/concurrency tests, coherent recovery and preserving-preview/accounting checks.

Keep P3F provider choices reversible: EagleView for address measurements and HOVER for blueprints are qualification priorities only. Future real measurements must still pass candidate comparison, independent quantity review and explicit estimating rebind before any purchasing source can be trusted.
