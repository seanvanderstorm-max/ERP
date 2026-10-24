# Phase 5I — declared opening balances with control tie-out

Implemented October 23, 2026 for local synthetic development. QuickBooks remains authoritative. Production remains unreleased. Nothing in this phase posts to a ledger, is verified against QuickBooks, is delivered, or is used by existing statements.

## Delivered

A protected **Opening balances** workspace (`/v1/openings`) records one declaration of the customer receivable openings carried in from QuickBooks on a cutover date. Each declaration pins an explicit as-of date (2000-01-01 up to today, UTC), private cited QuickBooks evidence (1–30 clean, current, branch-authorized document versions), a signed exact-cent **control** figure, and 1–500 declared lines per current enabled customer: `invoice_open`, `unapplied_credit`, `unapplied_receipt`. AR opening per customer is open invoices minus unapplied credits; unapplied receipts are shown separately and never netted. All money is exact decimal cents in strings and BigInt.

A frozen packet with `basisSha256` carries per-customer figures, entity totals, the control tie (`differenceCents = AR opening − declared control`), and an overlap list. The record follows draft → in_review → accepted / voided with `If-Match` revisions, idempotency keys with stable replay, a separate independent reviewer, and exact-hash acceptance (`PREVIEW_CONFLICT`). Acceptance is blocked when the control does not tie (`OPENING_CONTROL_DIFFERENCE`), when retained AR or cash shadow activity for a declared customer is dated on or before the as-of date (`OPENING_OVERLAP`), when customers or journals changed since preparation (`OPENING_SOURCES_CHANGED`), or when another declaration is already accepted (`OPENING_ALREADY_ACCEPTED`; replacing one requires an explicit reopen). Acceptance uses the entity-wide advisory lock shared with the other financial modules, plus a partial unique index.

Migration 034 adds three forced-RLS tables (`opening_record`, `opening_version`, `opening_command`), bringing the runtime total to 106. New grants `openings:read/write/review/export`. The recovery manifest re-derives every version's figures, control tie, evidence hashes and (for versions that re-prepare the packet) overlap from the declared lines and retained journals. The packet is explicit that it is declared only: `declaredOnly`, not `verified`, not `postedToLedger`, not `externallyReconciled`, `statementsUseOpenings:false`, not `delivered`.

## Evidence

Full API suite after all review fixes, same Linux workspace: **380 tests, 380 passed, 0 failed, 0 cancelled, 0 skipped, in 1,457,445 ms** (361 prior + 16 opening + 3 overlap), plus 2 application tests for the cents helper. Browser verification with the real built UI, two OIDC identities and headless Chromium passed nine checks (see `phase5i-browser-verification.json`), including self-acceptance denial, independent acceptance, private export, lost-submit replay, control-difference block, mobile history and CSRF/signed-out boundaries. Coherent restore with accepted and pending declarations and exact command replay: `phase5i-restore-verification.json`. Public build scan: `phase5i-public-build-scan.json`.

## Independent review

A fresh reviewer examined the module, tests and UI with pure-function probes only. The money core held on every probed edge case ("-0", leading zeros, 16-digit controls, 500 lines of 999999999999999, negative control, duplicate references).

**Important — fixed.** The recovery manifest recomputed each version's overlap against journals existing at that version's timestamp, including reject, revise and void versions that merely carry the old frozen packet. Shadow activity posted after acceptance, then a reopen, would make restore verification fail permanently. Only create, update, submit and accept versions now recompute overlap; every other version must carry the previous version's packet and data unchanged (`carry`). Tested by reopening an accepted declaration, voiding it, and tampering a reopen version. Note: the exact late-journal scenario cannot be built through the API, because cash and AR postings may not predate preparation; the rule is covered at the manifest level.

**Minor — fixed.** (a) A reopened record that carried an `effective_revision` could never be voided; migration 034 (not yet deployed anywhere) no longer forbids it and the service and UI allow it. (b) Duplicate-key guard is now canonical (NFKC, internal whitespace removed, case-folded) and text rejects C1 controls and zero-width/bidi characters. (c) As-of has a lower bound of 2000-01-01. (d) The UI reloads the latest saved version after a 409. 

**Minor — recorded, not changed.** The as-of "not in the future" check uses the UTC date, so a local date can pass for a few hours each evening (the statements module behaves the same). The manifest still trusts customer names/revisions and document scan state carried in the packet (bytes and hashes are re-verified). The form edits one evidence document although the data allows up to 30, and a customer disabled after drafting shows blank in the line selector.

One process note: editing migration 034 during a running full-suite triggered 102 `Migration checksum drift` failures in tests that ran after the edit. These were self-inflicted, not defects; the test database was reset and the entire suite was re-run from the start on the final code.

## Remaining gates

Everything open after Phase 5H is still open: Windows preserved-preview preservation check and a Windows full-suite run, real identity/scanner, production ledger and provider reconciliation, QuickBooks cutover policy and pilot acceptance. Opening declarations are not used by statements; that is a separate future contract.
