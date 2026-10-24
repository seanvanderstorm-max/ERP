# Phase 5A — financial authority, chart and period foundation

Implemented in local synthetic development for the US/Texas pilot. QuickBooks remains authoritative. Profiles, charts and period declarations are local governance evidence, not a connected ledger, imported chart, migrated opening balance or reconciled close.

## Delivered behavior

**Financial foundation** adds Accounting profiles, Chart of accounts, Period controls and Package readiness. Governance is entity-wide and requires explicit finance:entity authority plus current scope over every active entity branch. Profiles and charts are not attached to a placeholder job. Their private authority documents retain the actual accessible job/document/version owner. Preview admin controller scope is explicitly synthetic and covers the seeded entity branches; no business records are added.

A retained profile declares legal entity name, USD, QuickBooks book authority, cash/accrual basis, fiscal start month, monthly calendar, effective date and controller policy authority. Basis and policy are explicit; no tax treatment, connector edition, external chart or cutover is inferred.

Charts pin the exact accepted profile. Accounts have unique codes, names, types, typed control designations, active/postable status and validated acyclic parents. Parents are non-postable. Explicit cost-code/category mappings require active postable expense/cost-of-sales accounts with no control designation. Control accounts cannot silently absorb job-cost mappings. A chart can be declared without pretending it was imported or verified against QuickBooks.

Periods retain exact calendar-month boundaries and profile/date identity. Draft and effective periods cannot overlap; serialized creation and uniqueness guard concurrent commands. Initial periods must open through independent review. Accepted periods can be revised for a declared close or reopen with a reason, private proof, current policy and separate reviewer. Close/reopen acceptance requires its specific authority. Close requires an explicit external reconciliation declaration and cannot predate the period end. These declarations do not execute an external close or establish reconciled balances.

Package readiness pins current independently accepted profile, chart, open period and prepared handoff versions. It checks policy/chart effective dates, exact profile lineage, package date within the period, USD and every proposed account against the explicit accepted cost-code/category mapping. It freshly validates original handoff source/proof/capacity before readiness review and private download. Unknown, incompatible, inactive, control or differently proposed accounts block review. Pending corrections and changed source versions require explicit refresh and independent re-review. Discard retains accepted history but source revision changes remain visible.

Private readiness JSON is prepared_only with ledgerVerified=false, postingAuthorized=false, externalRelease=false and financialEffect=none. Validation is against the locally declared chart only. No AP, GL, payment, inventory, payroll, tax, canonical job-state, QuickBooks exchange or external messaging effect is activated.

## Persistence and controls

Migration 025 adds finance_record, finance_version and finance_command with forced tenant/entity RLS: 79 scoped runtime tables. Runtime history and command receipts are immutable, roots update narrowly and every command commits atomically. Current member grants and branch scope apply to reads, writes, replay, download and nonempty financial recovery exports. Entity/record identities remain frozen; accepted records retain effective evidence through corrections. No-op saves preserve the actual preparer. Review requires a different controller and exact submitted hash.

Routes /v1/finance-foundation, /sources, /:id, /:id/versions, /:id/checks and private /:id/prepared use session access. Mutations create/PATCH and submit/accept/reject/revise/discard/void require CSRF, stable command keys and existing-record If-Match. Grants finance:read/entity/write/submit/review/close/reopen/void/export and existing operational/private source reads apply. Entity-scope denial is shown locally without repeatedly reloading the parent workspace.

Coherent snapshot recovery includes financial records/history/receipts, declared calculations, source pins and actual private bytes. Current export membership is rechecked within the read-only snapshot. Original canonical command replay can use its original actor separately from the current export controller, restricted to the exported entity/branches. The isolated restore verifies accepted readiness, pending chart correction, exact replay and independent restored correction acceptance.

## Evidence and limits

See [verification](phase5a-verification.json), [Chrome workflow](phase5a-browser-verification.json), [recovery](phase5a-restore-verification.json), [preview preservation](phase5a-preview-preservation.json), [preview login](phase5a-preview-login.json) and [public build boundary](phase5a-public-build-scan.json). Independent review identified current export membership and persistent UI denial issues; both were corrected and rechecked. Focused tests also caught initial period snapshot normalization and recovery actor identity differences.

Preview: http://127.0.0.1:8787/workspace, synthetic admin/admin. Prior workspaces, accounting at /demo and original records/private evidence remain preserved. Production identity/scanner, business policy acceptance, real chart/period reconciliation, QuickBooks edition/access, provider qualification, migration and full pilot gates remain open. Full Phase 5 is unreleased. Next proposed slice: [Phase 5B vendor bills, credits and accounting preparation](PHASE-5B-NEXT-SLICE.md).

Final verification: **275 API + 28 application tests = 303 passing tests**, including 15 financial checks; nine Chrome workflow groups; UI/API builds; 79 forced-RLS tables; coherent restore/replay; unchanged preview hashes; retained accounting and 50-file public output scan. Full Phase 5 remains unreleased.
