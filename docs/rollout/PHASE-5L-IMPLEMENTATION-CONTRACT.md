# Phase 5L — supplier (A/P) opening declaration

Local synthetic development only. QuickBooks remains authoritative. Nothing is posted, paid, sent or written to QuickBooks.

## Accepted behaviors

1. The openings module gains a second kind, `supplier_opening`, beside `opening_balance`. Supplier lines are `bill_open` (may carry a due date), `vendor_credit` and `vendor_prepayment`, each keyed by `vendorId` of a current active vendor in an authorized branch.
2. Per vendor and in total: **AP opening = open bills − unapplied vendor credits**. Prepayments stay separate and are never netted. Money is exact decimal-string cents using BigInt.
3. A declared QuickBooks A/P control must tie to the cent, or acceptance fails with `OPENING_CONTROL_DIFFERENCE`.
4. Acceptance is blocked (`OPENING_OVERLAP`) when a retained AP shadow journal for a declared vendor is dated on or before the as-of date. A dated journal whose vendor cannot be resolved is listed as an overlap rather than skipped.
5. Only one declaration of each kind may be accepted. This is enforced in the service under the shared entity lock, by a partial unique index on (tenant, entity, kind) in migration 035, and in the recovery manifest. A supplier declaration never displaces or feeds the customer one. Customer statements (5J) read only the customer kind.
6. Access: supplier declarations need A/P visibility (`payables:read` + `shadow:read`), and customer declarations keep their A/R/cash requirement. Lists, sources and the report show only the kinds the viewer can see. Single-record reads and commands check the kind before revealing anything else.
7. The supplier packet states it is declared only, not verified, posted, reconciled, delivered or used by statements (`statementsUseOpenings:false`). Its export carries supplier-specific disclosures.
8. The customer packet is unchanged. Recovery recomputes each kind from its own ledger and requires reject, revise and void versions to carry the previous packet. AP journals are hash-verified before use.
