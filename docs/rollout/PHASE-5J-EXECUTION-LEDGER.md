# Phase 5J — statements use the accepted opening declaration

Implemented October 24, 2026 for local synthetic development. QuickBooks remains authoritative. Production remains unreleased. Nothing is posted, delivered or written to QuickBooks. No migration.

## Delivered

Statement and reconciliation packets gain a hash-pinned `opening` block (see `PHASE-5J-IMPLEMENTATION-CONTRACT.md`). With no accepted Phase 5I declaration the packet is exactly as in 5H (`openingBalanceKnown:false`). With one, the packet pins the declaration version id and hashes and applies the declared opening only when the customer is declared, the declaration date is on or before the cutoff, and no retained AR/cash journal for that customer is dated on or before the declaration date; otherwise it records why it was not applied. Applied: declared invoices, unapplied credits and receipts, AR opening, the declared lines, retained movement, **closing AR = declared AR opening + movement** and closing unapplied receipts. Declared lines are never merged into invoice/credit allocation rows. The statement export, entity report and Customer statements screen show the block; the report now lists declared-only customers.

Recovery recomputes the block from the pinned immutable opening version and pinned journals, never from today's accepted declaration, so reopening or replacing a declaration later cannot break history; tampering is detected. A frozen statement goes stale (`STATEMENT_SOURCES_CHANGED`) when the declaration is accepted, reopened or replaced. Opening packets now state `statementsUseOpenings:true`; the Opening balances screen and disclosures were updated.

## Evidence

Full API suite after review fixes: **387 tests, 387 passed, 0 failed, 0 cancelled, 0 skipped, in 993,708 ms** (380 prior + 7). Browser checks with the real built UI and two OIDC identities passed six checks for the new flow plus the unchanged 9 opening and 8 statement checks. Public build scan: `phase5j-public-build-scan.json`.

## Independent review

Read-only reviewer; no execution. Manifest recompute, double-counting boundaries, BigInt math and stale-basis detection came out clean (the Phase 5I carried-version flaw does not exist here because statements recompute only from pinned journals).

**Important — fixed.** (1) The `openings:read` gate applied only when a packet was recomputed; frozen statement reads (`get`, `versions`, `export`) now require it whenever an applied declared opening is present. (2) The Customer statements screen still printed "Opening balance unknown" beside an applied opening and in the report header; both are now conditional. (3) Phase 5I opening versions carrying `statementsUseOpenings:false` would fail recovery; the manifest now accepts either boolean. No opening record existed in any deployed database when this phase was built.

**Minor — fixed.** Declared-only customers appear in the report, and `openingBalancesEstablished` is true only if some customer's opening applies.

**Minor — recorded, not changed.** Malformed cents in tampered history would raise a raw error rather than `STATEMENT_INTEGRITY`; closing unallocated credits is not shown; with a declaration accepted, preparing a statement for an undeclared customer still needs `openings:read` and a declaration replacement makes unrelated statements stale (conservative); `acceptedDeclaration` integrity errors precede the grant check.

## Remaining gates

Unchanged: Windows preserved-preview check and Windows full-suite run, real identity/scanner, production ledger and provider reconciliation, QuickBooks cutover policy, pilot acceptance.
