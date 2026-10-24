# Phase 5J — statements use the accepted opening declaration

Local synthetic development only. QuickBooks remains authoritative. No posting, delivery or QuickBooks write.

## Accepted behaviors

1. A statement/reconciliation packet gains an `opening` block pinned by hash. With no accepted declaration it is `{applied:false,reason:'no_accepted_declaration'}` and the packet behaves exactly as in Phase 5H (`openingBalanceKnown:false`).
2. When an accepted declaration exists the block pins `declarationVersionId`, `declarationSha256` and `declarationBasisSha256`. The declared opening is applied only if (a) the statement customer is declared, (b) the declaration as-of date is on or before the statement cutoff, and (c) no retained AR or cash shadow journal for that customer is dated on or before the as-of date. Otherwise `applied:false` with reason `customer_not_declared`, `declaration_after_cutoff` or `activity_on_or_before_declaration_date`; the pin stays so the reason is recoverable.
3. When applied: `declared` figures (invoices open, unapplied credits, unapplied receipts, AR opening) and the declared lines are shown separately from retained activity; `closingArCents = declared AR opening + AR movement`; `closingUnappliedReceiptsCents = declared unapplied receipts + movement unapplied receipts`. `openingBalanceKnown` becomes `true` only when applied. Declared lines are never merged into invoice/credit allocation rows.
4. Reading an applied declaration inside a statement requires `openings:read` while a declaration is accepted.
5. Acceptance of a statement still requires its fresh packet to equal the frozen packet, so replacing, reopening or voiding the declaration (or new activity before its date) makes the frozen basis stale (`STATEMENT_SOURCES_CHANGED`).
6. Recovery manifest recomputes the block from the pinned immutable opening version and pinned journals, never from the current accepted declaration. Legacy 5H packets without the block must have `openingBalanceKnown:false`.
7. Opening packets state `statementsUseOpenings:true` (changed from false; no accepted declaration existed in any deployed database). Disclosures say statements show the declaration beside movement while it remains declared, unposted, unverified and undelivered.
8. Statement export and UI show declared opening, movement, closing and the pinned declaration hash with the same disclosures.
