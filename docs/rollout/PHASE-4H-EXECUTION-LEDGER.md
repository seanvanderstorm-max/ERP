# Phase 4H execution ledger

US/Texas pilot; existing systems QuickBooks/AccuLynx, with Sage 50 accounting depth retained as a benchmark. Implemented in synthetic local development. No production deployment, real-company import or external integration activation.

## Workflow and source semantics

**Job costs** adds four protected tabs. Cost documents retain actual invoice, credit or expense evidence with normalized vendor/type/reference identity, declared accounting date, USD, line quantities/units/categories, base/tax/freight/discount amounts, disputed net balances, optional authorized order-line associations and exact accepted receipt/case/field/completion references. Private proof is required for review. Source evidence is not an AP bill or settled credit. Source identity and original authorized issue association stay frozen after acceptance.

Cost allocations select the exact effective independently accepted document version, approved original budget version, source lines, partial quantities/components and explicit cost codes. Like units, each component and undisputed net capacity must reconcile across all effective allocations. A pending correction retains the original allocation reservation. Concurrent independent acceptances serialize; a second consumer cannot reuse exhausted capacity. A source correction cannot reduce quantities/components below effective allocations or silently change consumed categories. Positive charge and explicit credit directions remain distinct. Labor cost acceptance is gated until payroll/time contracts are accepted; subcontract invoices remain distinct.

Budget changes retain independent private authority and original approved estimate lineage. They change internal operational budgets only. Mapping/category rules preserve cost code meanings. Every effective-date cumulative code budget remains nonnegative, including backdated changes and replacement corrections. Original budget cannot be changed on accepted allocation/change/variance records. Converted contract lineage, when present, determines the original estimate version; an unlinked original budget requires explicit exception reconciliation and authority.

Variance reviews automatically pin all current cost roots and effective accepted evidence, commercial/production/daily/completion/delivery context and full supplier issue event history. The review date filters declared cost/change dates and chooses supplier authorization/cancellation state effective through end of that date. It is a current-evidence restatement through a declared date, not a reconstruction of what the team knew at an earlier instant; immutable prior reviews preserve those earlier accepted views.

Original budget, approved changes, current budget, authorized commitments, reviewed cost candidates, candidate-versus-budget variance, unallocated undisputed evidence and disputed amounts are separate measures. Unmatched commitments are calculated per purchase line after explicitly linked base-less-discount allocations, with separate tax and freight/order-charge balances. An overrun on one line cannot conceal another's unmatched balance. Unmatched invoice lines remain candidates without reducing unrelated commitments. Credits retain signed effects. These are monetary association gaps, not assertions of supplier liability or remaining physical fulfillment. Overlapping exposure measures are never summed into a forecast/profit figure. Posted accounting total is null with status not_connected, not zero.

## Control and persistence

Migration 023 adds cost_record, cost_version and cost_command, all with forced tenant/entity RLS, increasing runtime readiness checks to 73 tables. Server-owned canonical job/branch, current member/role intersections, exact hashes, separate reviewers, exception authority and private current clean documents guard review and replay. Accepted identity, source and budget controls apply to corrections. Source document reference uniqueness protects duplicate intake across command keys. History and command receipts are immutable to the runtime role; failures roll back root/version/receipt atomically.

GET /v1/job-costs, /sources?jobId, /:id, /:id/versions and /:id/checks expose scoped records and separate current-context checks from historical inspection. POST create and /:id/{submit,accept,reject,revise,discard,void}, plus PATCH /:id, require session/CSRF, Idempotency-Key and existing-record If-Match. Grants are cost:read/write/submit/review/review-exceptions/void/export plus existing commercial, operating and private document reads.

Cost, receipt, delivery-case, production and completion mutation admission uses the shared entity scheduler lock. Supplier issuance transactions join that lock so first authorization or cancellation cannot race an accepted variance snapshot. Existing source row and membership locks remain. Supplier network calls occur outside database transactions; no new external sending is activated.

## Recovery and verification

The coherent export/dump/restore process now includes cost roots, versions and exact command receipts. It validates original version/event pins, declared event timestamps, real private file bytes, quantities, source capacity, code mappings and reproduced cost/variance calculations. Accepted effective evidence survives pending corrections. A real restore verifies original update replay once and independent acceptance of the restored correction.

Evidence: [summary](phase4h-verification.json), [Chrome workflow](phase4h-browser-verification.json), [restore](phase4h-restore-verification.json), [preview preservation](phase4h-preview-preservation.json), [preview login](phase4h-preview-login.json), [public build scan](phase4h-public-build-scan.json). Browser artifacts are in artifacts/browser/phase4h. Isolated Chrome runner: services/roof-api/tests/browser/verify-job-costs.mjs, ROOF_BROWSER_SYNTHETIC=roof_phase4h_synthetic, both development/test env files, port 8788. Tests refuse the preserved preview database.

Independent read-only review identified dated budget balances, historical cancellation state, money-field synchronization after row removal, blank allocation placeholder handling and whole-order matching that could hide another line's gap. Each issue was corrected with targeted coverage; final recheck is recorded with verification evidence.

The preserving preview remains http://127.0.0.1:8787/workspace, admin/admin. No cost/business fixtures are inserted there. Existing business/private/audit bytes are hash-compared before and after the additive migration. Prior workspaces and accounting at /demo remain available. The public build excludes private fixtures, service source, environments and internal rollout documents.

## Remaining gates

No source or allocation acceptance creates AP, GL, inventory, payroll, payment, warranty, customer legal acceptance, canonical closeout or QuickBooks posting. Real identity/scanner, company accounting/authority policies, QuickBooks edition/access, supplier activation, provider qualification and full pilot acceptance remain open. Next proposed development: [P4I cost reconciliation and accounting handoff preparation](PHASE-4I-NEXT-SLICE.md).

Final verification: **243 API tests + 28 application tests = 271 passing tests**, including 20 job-cost checks; nine Chrome workflow groups; UI/API builds; 73 forced-RLS tables; coherent restore/replay; preserved preview hashes and 48-file public output scan. Full Phase 4 remains unreleased.
