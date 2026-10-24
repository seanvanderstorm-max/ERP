# Phase 5L — supplier (A/P) opening declaration

Implemented October 24, 2026 for local synthetic development. QuickBooks remains authoritative. Production remains unreleased. Nothing is posted, paid, sent or written to QuickBooks.

## Delivered

The Opening balances screen now has **Customer openings** and **Supplier openings** tabs. A supplier declaration lists, per active vendor, open bills (optionally with a due date), unapplied vendor credits and prepayments, all taken from cited QuickBooks A/P evidence. **AP opening = open bills − vendor credits**; prepayments are shown separately. A declared A/P control figure must tie to the cent.

Acceptance needs a separate reviewer on the exact hash. It is blocked when the AP shadow ledger has any journal for a declared vendor dated on or before the as-of date. A dated journal whose vendor cannot be resolved is listed rather than skipped.

The rule "one accepted declaration" now applies per kind, through migration 035 (kind check widened, partial unique index on tenant, entity and kind), the service, and the recovery manifest. A supplier declaration never touches the customer one, and customer statements read only the customer kind.

Supplier records need A/P visibility (`payables:read` + `shadow:read`). Lists, sources and the report show only the kinds a viewer can see. The customer packet is unchanged. AP journals are hash-verified before use.

## Evidence

Full API suite after review fixes: **394 tests, 394 passed, 0 failed, 0 cancelled, 0 skipped, in 1,108,241 ms** (387 prior + 7 supplier). Customer openings (16), statement openings (7) and statements (9) pass unchanged. Browser checks with the real built UI (rebuilt on the laptop), two OIDC identities and headless Chromium: the new supplier flow passed 6 checks (`phase5l-browser-verification.json`). The customer opening flow (9) and statement-with-opening flow (6) still pass against the same bundle.

## Independent review

A read-only reviewer probed only the pure functions.

**Important (fixed).** The supplier export hard-coded `statementsUseOpenings:true`. It now reflects the packet value (`false` for suppliers), and a test checks it.

**Minor (fixed).**
- The manifest now requires `statementsUseOpenings:false` for supplier versions. Customer versions may be either value, because 5I-era histories carry `false`.
- AP journals are hash-verified.
- A journal without a resolvable vendor fails closed. The reversal fallback is cycle-safe instead of depth-limited.
- Kind access is checked before the revision check in commands, so a viewer without A/P access learns nothing from a 409.
- The customer screen no longer says "not used by statements".

**Minor (recorded, not changed).**
- Single-record reads return 404 versus 403, which reveals whether a UUID exists. This needs the UUID, so it is low impact.
- Recovery needs access to every kind present (fail-closed).

## Remaining gates

Unchanged: Windows preserved-preview check and Windows suite run; real identity and scanner; production ledger and provider reconciliation; QuickBooks cutover policy; pilot acceptance. Nothing uses the supplier declaration yet; for example, there are no supplier statements.
