# Phase 6B — supplier payment shadow ledger

Implemented October 28, 2026 for local synthetic development. This is the second P6 slice. QuickBooks remains authoritative. Production remains unreleased. No money moves, no bank is called, nothing is written to QuickBooks.

## Delivered

A new protected **Supplier payment ledger** workspace (`/v1/supplier-payment-shadow`, migration 037, grants `disbursement-shadow:read/write/submit/review/post/export`) mirrors the Phase 5G cash shadow ledger for the payables side. It posts accepted Phase 6A payments and applications to a separate synthetic ledger.

- **Policies** pin the accepted USD accrual profile, chart and open period, and declare three distinct accounts: a bank asset (control `bank`), an unapplied-payments asset (no control) and an A/P liability (control `ap`). Treatments must be the explicit `bank_to_unapplied` and `unapplied_to_ap_and_credit_transfer`, and the policy must be enabled. One live policy per profile.
- **Entries** post one accepted 6A record version once. A payment credits the bank and debits unapplied payments. A payment-funded application debits the bill's A/P (the same control the AP shadow posted) and credits unapplied payments; a vendor-credit-funded application debits the bill's A/P and credits A/P, a zero-net transfer. Lines are compact, balanced, whole-cent, one side each, and carry the vendor, bill, funding and A/P journal links. An application posts only after its exact funding payment version is posted, and not before that payment's accounting date.
- **Reversals** swap the original rows exactly, once per target. A payment cannot be reversed while a payment-funded application is still active (`DISBURSEMENT_SHADOW_DEPENDENCY`). **Replacements** need a reversal first, once, and a new independently accepted source version.
- **Cross-module guard.** The AP shadow ledger (Phase 5C) now refuses to reverse a bill's or vendor credit's A/P journal while a posted supplier-payment application still allocates against it (`SHADOW_DISBURSEMENT_DEPENDENCY`), the same protection 5G added for customer AR. Dependent journals are hash-verified before the check.
- **Posting** needs `disbursement-shadow:post` and `ROOF_DISBURSEMENT_SHADOW_POSTING=synthetic_only` on the marked loopback synthetic database. Submit, independent exact-hash accept and explicit post are distinct commands with If-Match revisions and idempotency keys; a lost committed post response replays once without a duplicate.
- The **report** shows bank, unapplied and A/P movement, payment recognition, payment application and credit allocation totals, a bank/unapplied/A/P tie-out, per-vendor rows, source status per 6A record and the journal activity. Opening balances are disclosed as unknown. The 6A preparation report and the AP shadow report are unchanged by 6B postings.
- Recovery: a scoped manifest re-derives every packet, line and dependency rule and detects tampering (`DISBURSEMENT_SHADOW_INTEGRITY`); `verify-restore` compares it before and after. `/ready` now verifies forced RLS on the four new tables (113 tables).
- UI: `src/SupplierPaymentShadowWorkspace.jsx`, API methods `supplierPaymentShadowRead/Command`, nav entry **Supplier payment ledger**. The preview server enables the 6B synthetic posting flag.

## Evidence

Supplier payment shadow tests: 9 of 9 pass. They cover:
- routes behind authentication
- the empty report and settings
- policy account-type and treatment gates
- posting lines and tie-out, with the 6A and AP reports unchanged
- the funding-payment requirement, the runtime gate and immutability
- separate reviewer and grants
- linked reversal, the payment/application dependency, the new cross-module AP guard, and replacement with a corrected payment version
- the pure balanced-lines rule
- coherent restore with tamper detection and command replay

The Phase 6A suite (8) still passes against the shared fixture, and the cash shadow (11) and AP shadow (9) suites pass with the new guard in place.

Browser checks used the real UI, rebuilt on the laptop, with two OIDC identities in headless Chromium (`tests/browser/verify-supplier-payment-shadow.mjs`). Eight checks passed:
- a posting policy prepared through the form, with self-approval denied
- independent exact-hash policy acceptance
- a lost committed post that replays once without duplicate payment recognition
- payment recognition and a partial bill allocation that tie out, with the A/P books and the 6A preparation report unchanged
- a private immutable posting audit download
- a linked reversal that restores synthetic unapplied payments while preparation reservations remain
- mobile layout with no overflow or page errors
- CSRF and signed-out read boundaries

Full API suite on the final code: **411 tests, 411 passed, 0 failed, 0 cancelled, 0 skipped, in 2,305,599 ms** (402 prior + 9). Details in `phase6b-verification.json`.

## Independent review

A read-only reviewer compared the module line by line with the verified Phase 5G cash module and probed the pure functions. service, manifest, http and migration 037 are faithful ports; the sign and account-type flips in packet and report were confirmed correct, including the BigInt aggregates and tie-out.

**Important (fixed).** Nothing outside the module protected a posted application from its A/P source being reversed: the AP shadow reversal branch had no dependency check (5G had added one for AR). Added `SHADOW_DISBURSEMENT_DEPENDENCY` in `src/shadow/packet.ts`, scanning active supplier-payment journals for a bill journal or a credit funding journal equal to the target, with a test.

**Minor (fixed).** The preview server did not set `ROOF_DISBURSEMENT_SHADOW_POSTING`, so the 6B screen would report synthetic posting disabled.

**Minor (recorded, not changed).**
- Request evidence is verified with the finance proof (no branch lock), consistent with 6A rather than 5G; a vendor's branch is checked for membership but not locked.
- On a credit-funded application the `credit_ap` row's `apJournalId` is the bill's journal; the credit's own journal is only in `payload.funding.journal`.
- Vendor-credit funding is covered by the pure-lines test only; no DB-backed test posts a credit-funded application (same gap as the cash module).
- The 6B test fixture is inlined in the test file rather than a helper.

## Remaining gates

Nothing is paid. Real bank movement, bank reconciliation, payroll, commissions, controller policies, the Windows preserved-preview check and Windows suite run, and pilot acceptance remain open. QuickBooks remains authoritative.
