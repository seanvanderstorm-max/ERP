# Verification — October 15, 2026

## Executed automated checks

- `npm test`: 22/22 passing, no skipped or failed tests. Tests include the end-to-end accounting sequence, immutable history, approval/completion preconditions, exact balance, idempotency replay/collisions, stale command revision, local actor/entity/tenant scope, period locks, linked reversals and dependencies, amount/date validation, exact rational FX rounding, overpayment liabilities, cutoff reports, deterministic replay and 40 seeded randomized posting/reversal scenarios.
- All 10 numerical fixtures returned their explicit expected values. Retainage, insurance split, receipts/returns, credit memos, FX and consolidation fixtures are independent scenarios, not complete implemented modules.
- `npm run build`: production Vite compilation completed successfully.
- `node tools/prepare-public.mjs`: all 13 local documentation links validated; eight Markdown files, one migration CSV and the proposed SQL schema prepared for publication.
- Real pinned REA 6.4.0 invocation analyzed both source files with zero parse failures. Evidence includes file hashes and bounded-analysis limitations.

## Observed browser checks

Using the built application's development preview in Codex's browser:

- Overview displayed $32,000 revised contract, $17,000 actual cost, $15,000 forecast profit and $10,000 collected for the seeded fixture.
- Deposit application review displayed **Preview · not posted**, debit deposits $10,000 / credit AR $10,000, and confirmation advanced to final payment.
- Final receipt review showed debit cash $22,000 / credit AR $22,000. Confirmation changed collected cash to $32,000.
- Bank reconciliation review explicitly created no journal; confirmation showed reconciled and did not duplicate cash.
- Close showed six verified checks. Explicit approved lock succeeded and the UI displayed **Period locked**, with the action disabled.
- Reports displayed $32,000 recognized revenue, $17,000 cost, $15,000 gross profit, seven balanced journal entries and trial balance **$49,000 debits = $49,000 credits**, with 10/10 passing fixtures.
- A field draft containing 12.5 squares and a multiword note saved and survived page reload, preserving continuous typing. No server sync or posting was claimed.
- A new synthetic planning draft appeared with Draft status and Not contracted; it did not alter accounting balances.
- Responsive field and overview screens inspected at 390 × 844; layout fit the phone viewport and navigation opened. The temporary viewport override was reset afterward.

The development console recorded duplicate-root warnings during hot source replacement, before page reload. No duplicate financial commands or journal effects resulted. Production runtime is verified separately after deployment.

## Command-center remodel checks

The supplied HTML and screenshots were used as design references. ROOF branding, synthetic sample amounts, source records, and accounting policies remain intact. The new charts replay actual workflow states; the forecast is a deterministic collection/settlement scenario, and the close ring reports six actual checks.

- Visually inspected desktop at 1440 × 1000, tablet at 834 × 1194, and mobile at 390 × 844. Tablet uses paired KPI cards and a horizontal donut legend; mobile stacks the panels. No document-level horizontal overflow occurred.
- Verified the 834 × 390 landscape rail scrolls vertically, with Settings reachable below the initial viewport.
- Accrual/cash chart selection and job-cost transaction filters changed the displayed source data correctly.
- A transaction opened its balanced journal evidence. The cost-panel menu opened the Costs tab directly.
- Expanded forecast exposes collection percentage controls. At 0% collection, the seed scenario correctly changes from $15,000 to −$7,000 cash after settlement.
- The dashboard action opened a preview of the $10,000 deposit application. Confirming in the isolated local preview added one entry, reduced pending workflow actions, and increased close readiness from 3/6 to 4/6.
- No browser console errors were captured in the fresh remodeled preview.

## Not demonstrated

Server-side authorization and tenant isolation, database transaction/rollback/concurrency behavior, tamper-proof persistent audit, real approval separation, database migration execution, provider/webhook behavior, live payroll or payments, offline server sync, full accessibility conformance, load targets, backup restoration, disaster recovery, vulnerability/penetration testing and production accounting acceptance remain open delivery gates.

No production credentials or real business records are included in the frontend. The public SQL file is a proposed schema, not evidence of a deployed backend.

## Published release verification

Netlify production deploy `6ad10f575b702a9c8c390443` is ready and published at https://roof.seanharris.net. The domain uses Netlify-managed DNS and a valid wildcard certificate. Both the HTTPS document and production JavaScript asset returned 200. CSP, HSTS, nosniff, referrer policy and denied camera/microphone/geolocation headers were verified.

The live browser displayed the seeded financial dashboard and the REA integration view with version 6.4.0, two analyzed files, 17,272 AST nodes, zero parse failures and verified source hashes. No production-origin browser error was reported; the console's earlier localhost hot-reload warnings remained historical. A full-page screenshot is saved at `artifacts/browser/roof-live.jpg`.

The deployment can be inspected at https://app.netlify.com/projects/roof-seanharris/deploys/6ad10f575b702a9c8c390443. Production state is synthetic and browser-local; publishing a Netlify site does not satisfy the outstanding production-accounting gates.

## Published remodel verification

Netlify production deploy `6ad115df9316f0732354790f` is published at https://roof.seanharris.net. The production build completed successfully after refreshing the REA evidence. All 22 tests passed again.

The live custom-domain browser showed the remodeled dashboard, local IBM Plex typography, interactive navigation, and fresh REA 6.4.0 evidence: three source files, 22,697 AST nodes, zero parse failures, and matching source hashes. The evidence was generated at `2026-10-15T18:04:42.446Z`, with ID `ev_7d01f6e8907eda81cd8c5594a128d808b0b1eadfbc294e0ae09fc69e59103ecd`. No live browser console errors were reported.

The release screenshot is `artifacts/browser/roof-remodel-live.jpg`. Temporary test tabs were closed and viewport overrides reset. The existing production browser data was preserved; the posting test ran only against the separate localhost preview.

Deploy details: https://app.netlify.com/projects/roof-seanharris/deploys/6ad115df9316f0732354790f.
