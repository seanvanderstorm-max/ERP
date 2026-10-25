# Phase 6A — supplier payment preparation

Implemented October 24, 2026 for local synthetic development. This is the first P6 slice (bank, payments, payroll, commissions). QuickBooks remains authoritative. Production remains unreleased. Nothing is paid, posted, settled, sent or written to QuickBooks.

## Delivered

A new protected **Supplier payments** workspace (`/v1/supplier-payments`, migration 036, grants `disbursements:read/write/submit/review/void/export`) mirrors the Phase 5F customer receipt preparation for the payables side.

- **Policies** pin the accepted USD accrual profile, chart and open period, plus a declared bank asset and an A/P liability control. The payment and application treatments must be explicitly preparation-only.
- **Payments** record an observed payment to an active vendor, whose identity is verified against its immutable history. Each has a method, exact cents, a normalized internal reference, a bank/check reference and private evidence. Clearing stays `not_verified`. References are deduplicated, accepted amounts cannot shrink, and identities stay frozen.
- **Applications** propose exact-cent allocations of an accepted payment or a posted vendor credit. Each allocation targets an accepted bill with an active, unreversed, exact-version AP shadow posting. That posting's journal lines must equal what the shadow ledger writes for that bill version. Funding and bills must belong to the same vendor, profile, chart and A/P control. They must not postdate the application, either by document date or by posting date. Capacity checks block duplicate allocations, overuse of a source and over-application of a bill. Accepted allocations cannot be removed or reduced.
- **Payables** now refuse to accept a corrected bill or vendor credit below the supplier payment claims already accepted against it (`PAYABLE_DISBURSEMENT_CLAIMS`). The report also flags any such case as `over_applied_after_correction`.
- The report shows payments, bills and credits with their reserved and remaining preparation capacity. Prepared exports are private JSON. Restore is coherent: the recovery manifest re-derives every calculation, pin and journal line, and `verify-restore` includes it.
- `/ready` now verifies forced RLS on the statement, opening and disbursement tables (109 tables).

## Evidence

Supplier payment tests: 8 of 8 pass. They cover:
- policy readiness and uniqueness
- observed-only payments and claim retention
- exact-cent bill and payment capacity, including over-application blocked
- the unposted-bill block
- independent exact-hash review, prepared export and A/P-gated access
- tamper detection and coherent restore with command replay
- the pure claims rule

After the review fixes, the payables, AP shadow, identity and delivery-resolution suites passed 47 of 47, and the HTTP suite passed 2 of 2.

Full API suite on the final code: **402 tests, 402 passed, 0 failed, 0 cancelled, 0 skipped, in 1,966,484 ms** (394 prior + 8). Browser checks used the real UI, rebuilt on the laptop, with two OIDC identities in headless Chromium. Seven checks passed:
- a policy prepared through the form and accepted by a second person
- a lost committed save that replays once without creating a duplicate
- an observed payment accepted without asserting cleared funds
- an allocation to a posted bill, with self-acceptance denied
- exact capacity, with nothing paid or settled
- a private prepared export
- mobile layout, CSRF and signed-out boundaries

The browser check found one real defect, now fixed. The payment form filtered evidence jobs to the selected vendor (carried over from the customer screen), which left the list empty. Vendors have no job link, so the filter was removed. The customer opening checks (9) and supplier opening checks (6) still pass against the same bundle (`phase6a-browser-verification.json`).

## Independent review

A read-only reviewer compared the module line by line with the verified Phase 5F cash module. It found no translation bugs in the field mapping, the active-posting lookup, concurrency, money handling or credits (pure probes).

**Important (fixed).** A bill corrected downward after an accepted application could be over-applied, because payables never read supplier payment claims. Payables now rejects that correction with `PAYABLE_DISBURSEMENT_CLAIMS`, and the report flags any legacy case. The claims rule is unit-tested. An end-to-end test of a downward correction was not possible: the fixture's chart revision, needed to add a bank account, blocks re-acceptance of that bill for an unrelated reason. Every bill acceptance in the existing suites now passes through the guard.

**Minor (fixed).**
- The AP journal lines must now equal the shadow ledger's rows for that bill version (in both the packet and the manifest).
- Applications cannot predate a bill's or credit's posting date.
- Payable proofs are re-verified the way payables verifies them (no active-branch requirement).
- The vendor is verified against its immutable history, and the manifest requires the vendor version pin.
- `/ready` now covers the statement, opening and disbursement tables.

**Minor (recorded, not changed).**
- Payment evidence is not required to belong to the vendor. Vendors have no job link, and the contract is silent on this.
- Two manifest checks are missing, the same gaps as the cash module: that a journal was still unreversed at the version time, and that the claim set is complete.
- A vendor edit makes existing payment preparations stale until re-reviewed (same behavior as cash with customers).
- There is no end-to-end test of vendor-credit funding (the pure probes pass).

## Remaining gates

Nothing is paid or posted. Payment posting, reversal and bank reconciliation need a later, separate contract. Still open: the real bank/provider, controller policies, the Windows preserved-preview check and Windows suite run, and pilot acceptance.
