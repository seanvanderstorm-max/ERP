# Phase 5B — vendor bills, credits and accounting preparation

Implemented in local synthetic development for the US/Texas pilot. QuickBooks remains authoritative. This slice prepares reviewed supplier documents and proposed balanced accounting; it does not create a posted AP subledger, GL journal, tax filing, supplier settlement, credit application or payment.

## Delivered workflow

**Bills & credits** adds Vendor bills, Supplier credits and Tax treatment policies. Each bill/credit selects an original accepted supplier invoice/credit source, exact financial-readiness versions and actual accepted allocations. Original supplier/reference, USD, source direction, components and source-version lineage come from retained evidence. Users declare document/accounting dates and explicit supplier terms; bills require due dates, credits have no payment due date. No invented invoice amounts or parsed terms are assumed.

A retained source has one preparation identity across draft and accepted records. Accepted corrections cannot remove allocation claims or substitute another source. Later reviewed partial allocations can extend the existing document through independent review. Pending corrections retain effective evidence and disable prepared download. A source reference cannot be duplicated through a different command key; existing source registry uniqueness protects normalized vendor/type/reference identity. Concurrency serializes claim admission and immutable root/version/receipt writes commit atomically.

Original source total, prepared portion, original disputed evidence and unprepared undisputed amount are shown separately. Unprepared is not a posted payable balance or physical fulfillment measure. Invoice direction and supplier credit direction remain distinct. Supplier return/request facts remain in upstream matching evidence; approval of a credit does not apply it to an invoice or confirm supplier settlement.

Financial readiness is reproduced freshly through the accepted profile, declared chart/open period, handoff matching, actual source/receipt/case facts, private proof and quantity capacity. Multiple selected readiness packages must share the same exact policy/chart/period lineage. Every selected allocation must match the source and current accepted versions. Current active supplier evidence is pinned separately from original source supplier evidence. Source or supplier changes, pending policies/readiness or replaced private proof block preparation until explicit refresh/review.

## Explicit accounting gates

Tax policies pin exact accepted accounting profile/chart versions and a declared effective date, treatment, controller authority and current private proof. Only independently declared nonrecoverable expense treatment is supported initially. Unconfigured/recoverable-policy drafts cannot authorize preparation. Approval and replay require separate payables:review-tax authority in addition to independent controller review. No tax rate, jurisdictional rule, recoverability or filing decision is inferred.

Proposed accounting requires an active postable liability account explicitly designated AP control and explicit accepted active non-control expense/cost mappings. Cash-basis recognition, payroll and inventory valuation remain separate unconfigured contracts. The declared accrual preview shows base, discount, freight and expense-tax components separately. Whole-cent arithmetic balances exactly; credits reverse component/AP directions. Missing treatment, invalid control accounts, unsupported basis, stale/out-of-period/future dates or missing allocation facts block acceptance. Account validation is against the local declared chart, not a connected QuickBooks chart.

Accepted private JSON download rechecks current membership, exact retained evidence, supplier status and source basis under shared mutation admission. It states prepared_only, ledgerVerified=false, postingAuthorized=false, externalRelease=false and financialEffect=none. Historical snapshots remain inspectable when current preparation becomes stale.

## Persistence, access and recovery

Migration 026 adds payable_record, payable_version and payable_command with forced tenant/entity RLS: 82 scoped runtime tables. Entity-wide financial authority and every active entity branch are required through current membership intersection. Grants payables:read/write/submit/review/review-tax/void/export apply alongside existing financial/source/private reads. Access denial is retained locally instead of repeatedly reloading the workspace.

Routes /v1/payables, /sources, /:id, /:id/versions, /:id/checks and private /:id/prepared expose protected records. Create/PATCH and submit/accept/reject/revise/discard/void require CSRF, stable command keys, existing-record If-Match, exact submitted hash and separate preparer/reviewer. Retained identity and allocation claims apply to revisions; unaccepted drafts can be voided without erasing history. No-op saves preserve actual preparer identity.

Coherent recovery includes payable roots, all versions, exact command receipts, current export membership, source pins, real private bytes and reproduced component previews/claim checks. Distinct version-ID/hash pairs are checked against immutable source history; a rehashed divergent upstream snapshot cannot reuse an earlier validated ID. The same cache-key correction was applied to financial source verification. The isolated restore retains an accepted bill with pending correction, exact replay and independent restored approval before a fresh private preparation download.

## Evidence and remaining gates

Final verification: **292 API/database/recovery tests + 28 application tests = 320 passing**, including 17 payable checks. All ten Chrome workflow groups passed with no page errors. API/UI builds passed (1623 UI modules); 51 public files scanned; 82 scoped runtime tables; isolated payable restore matched two records/eight versions. Preview preservation hashes match and no payable fixtures were inserted. Large retained evidence is inspected through lazy compact references and an explicit full private JSON download, avoiding eager multi-megabyte history rendering.

Evidence: [verification](phase5b-verification.json), [Chrome workflow](phase5b-browser-verification.json), [restore](phase5b-restore-verification.json), [preview preservation](phase5b-preview-preservation.json), [preview login](phase5b-preview-login.json) and [public output boundary](phase5b-public-build-scan.json). Tests run in the isolated synthetic database; Chrome uses port8788 and ROOF_BROWSER_SYNTHETIC=roof_phase5b_synthetic. Independent review found the version-ID-only cache weakness; the fix and divergent-snapshot regression were rechecked with no remaining important findings.

The preserved preview remains http://127.0.0.1:8787/workspace, synthetic admin/admin. No supplier bills, credits or tax policies are inserted there. Original business/private/audit bytes, prior workspaces and sample accounting at /demo remain preserved. No deployment, real-company import, external sending, payment, tax filing, stock/payroll effect or QuickBooks write was activated.

Production identity/scanner, actual controller/company policies, real tax/cash/inventory/payroll contracts, opening balances, QuickBooks edition/access and migration/full pilot acceptance remain open. Full Phase 5 is unreleased. Next proposed development: [Phase 5C shadow ledger and controlled journal posting](PHASE-5C-NEXT-SLICE.md).
