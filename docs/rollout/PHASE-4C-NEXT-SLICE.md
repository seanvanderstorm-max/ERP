# Phase 4C — controlled material receipts and delivery discrepancies

Implemented and verified in synthetic development; production unreleased. See [execution ledger](PHASE-4C-EXECUTION-LEDGER.md) and [verification](phase4c-verification.json). The original scope below is retained as the planning baseline. Preserve Phase 4A prepared purchase evidence and Phase 4B authorization, issuance identities, uncertainty and receipts.

Add durable, branch-scoped material receipt drafts tied to an explicitly selected acknowledged supplier purchase and frozen line quantities/units. Record actual delivery date, job destination, packing-slip reference/private evidence, received/damaged/rejected quantities and operator observations. Support partial deliveries without silently exceeding the authorized quantities. Distinguish supplier acknowledgment, physical receipt and any later bill/payment.

Use exact decimal arithmetic and controlled units. Over-delivery, substitutions, missing items, damaged goods, quantity/unit mismatches and unacknowledged/uncertain supplier orders require explicit discrepancy handling and independent review. Versioned corrections retain original receipts; retries and concurrent receipts cannot over-receive a line. Actual supplier package/SKU conversions need reviewed conversion rules before automatic matching.

Keep warehouse stock, costing/valuation, job actual-cost recognition, supplier bills/AP, payments, tax calculation and QuickBooks effects separate until their own accepted accounting contracts are implemented. Receipt acceptance in this slice is operational evidence, not a GL posting.

Include protected mobile capture, immutable history, tenant/entity/branch permissions, private-file gates, idempotency, coherent recovery and preserving-preview/accounting checks. Production supplier and spending policy acceptance, identity/scanner and P3F provider/real-source qualification gates remain open. No unsupported live provider or financial behavior may be enabled as a shortcut.
