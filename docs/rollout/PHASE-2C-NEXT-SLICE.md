# Phase 2C — versioned estimating foundation

October 17, 2026. Implemented and verified in synthetic development; not released. See [delivered implementation and evidence](PHASE-2C-IMPLEMENTATION.md). The following scope is retained as the accepted execution baseline after P2A CRM and P2B inspection foundations.

Build a synthetic estimate linked to a specific completed inspection revision, lead and canonical property. Preserve source lineage and the inspection's limitations. Subsequent field changes must not silently alter an existing estimate's quantities or assumptions. Define an explicit reviewed revision/rebase flow for new inspection evidence.

Establish versioned line items and assemblies with quantity/unit, measurement basis, supplier/manual price provenance, material/labor/equipment/subcontract categories, waste assumptions and explanatory notes. Keep cost, markup/margin, customer price, discounts and tax treatment distinct. Use bounded decimal quantities and exact money calculations; never infer Texas tax treatment from the state name. Unknown supplier prices or policy inputs must be visibly unresolved, not invented.

Deliver capture/edit/review/frozen-version history, reproducible totals, internal alternatives and explicit approval rules. Reject stale edits, unsafe numeric values, ambiguous units and repeated command effects. Preserve tenant/entity/branch access, role separation and idempotent commands. Do not post revenue, receivables, purchases or commitments merely because an estimate is approved.

One accepted synthetic flow should create an estimate from reviewed inspection evidence, revise quantities/assumptions/prices, reproduce exact independent expected totals, retain prior versions and restore all lineage/audit/receipts. Include concurrent edits, lost-response retries, authorization changes, mobile browser checks and backup/replay evidence.

Proposal delivery, signatures, frozen commercial acceptance, customer portal, insurer approval and accepted conversion to canonical jobs remain separately scoped after the estimate contract is verified. Supplier connectors, outbound sends, real company imports and accounting cutover require their own explicit acceptance and access. Existing accounting screens remain accessible; QuickBooks/AccuLynx remain current systems and Sage 50 remains the depth benchmark.
