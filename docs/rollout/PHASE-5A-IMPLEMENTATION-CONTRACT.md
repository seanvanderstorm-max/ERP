# Phase 5A implementation contract

Deliver entity-wide accounting profiles, versioned declared charts with explicit operational cost mappings, reviewed monthly period controls and package financial-readiness reviews. QuickBooks stays authoritative; USD and monthly fiscal calendars are the supported first slice. No opening balances, tax treatment, provider edition, ledger import or posting is inferred.

Financial governance requires explicit finance:entity authority and scope over every active entity branch, checked against current membership. Private authority proof retains its original accessible job/document/version owner. Policy and chart records are entity-wide, not attached to a placeholder job. Readiness pins a real accepted handoff package and its job.

A single retained profile governs the entity. Charts pin its exact accepted version and remain locally declared/unconnected. Accounts retain unique codes, typed controls, active/postable status and acyclic parent references. Explicit cost-code/category mappings must select active postable expense/cost-of-sales accounts without control designations. Current proposed handoff accounts must match those approved mappings.

Periods use exact calendar-month boundaries, never overlap and retain their profile/date identity across corrections. Open/close/reopen are reviewed declarations with separate close/reopen authority, explicit reasons/private evidence and independently accepted transitions. Closing is not a reconciled ledger close. Pending corrections block dependent readiness but preserve accepted history.

Readiness pins current accepted profile/chart/open period/package versions, checks effective dates, currency, mappings and freshly validated handoff evidence. Accepted readiness becomes stale when any source changes; a fresh private preparation download must recheck it. No AP/GL, tax, payment, payroll, inventory, connector write or external release.

Require atomic immutable versions/receipts, forced RLS, current grants, branch/entity isolation, CSRF, revision/hash review, independent preparer/reviewer, retained corrections, concurrency, private proof freshness and coherent restore/replay. Preserve the preview with no financial fixtures. Verify API behavior, real Chrome/mobile/lost response, full regressions and public-output exclusion.
