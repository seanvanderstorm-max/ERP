# Phase 4F — field execution and daily production records

October 18, 2026. Implemented for synthetic development under the sponsor's phased rollout. Full production/company/pilot acceptance remains open.

## Delivered workflow

The protected **Field records** workspace captures daily actual facts against an explicitly selected immutable approved production-plan version. Its original job, planned crew, scope, intervals, requirements, private readiness evidence and source hash remain retained. Historical approved versions remain selectable after later reassignment, revision or cancellation. A cancellation version is not an approved work package and cannot replace the original source.

The capture form exposes approved scope, crew, dates/timezone, material requirements and hash before entry. A report records actual field date and timezone, declared actual crew, arrivals/departures, work-package quantities, operational material observations, weather/site declarations, blockers, follow-up, differences and private daily evidence. A different authorized supervisor accepts the exact submitted facts. This acceptance does not authorize future work, mark safety/site issues resolved, complete a job or reactivate a cancelled plan.

## Actual attendance and daily identity

Actual intervals use canonical UTC minute instants and an explicit timezone, with local-time entry/display. The UI reuses the existing timezone conversion rules and explicit earlier/later choice for repeated clock times. Arrival must fall on the declared local field date; departure must follow within 26 hours. This permits an overnight shift without manufacturing a second day's attendance. Actual intervals cannot overlap or follow an open arrival.

An arrival with no departure can be saved and backed up as a draft. It cannot be submitted as a completed daily attendance interval. Closed elapsed minutes are reproduced exactly from retained instants, while open intervals remain separately visible. The result is observed elapsed time, not payable labor, employee attendance, payroll hours, breaks, overtime or compensation.

Submission and acceptance reject future field dates or departures after server time, with no future-time grace period. Dates/actual facts can be entered retrospectively, but plan differences are retained and reviewed. Up to 20 actual intervals are supported. A genuine blocker-only report can contain zero attendance, work and material quantities; it does not invent activity to satisfy a work counter.

One active report per canonical plan/date/declared actual crew prevents duplicate daily capture across approved versions of that plan. Different command keys racing through actual PostgreSQL connections cannot create a second report. Repeating the original command key returns the exact prior result. Accepted date/crew identity remains frozen through corrections; identity corrections are explained in retained observations rather than silently rekeying accepted facts. Separate plans are separate report identities; no cross-job payable-time aggregation is inferred.

## Work, materials and blockers

Work observations select an original approved work-package key, explicit supported unit, exact nonnegative quantity and explanatory notes. One observation per work package is supported in each daily record. No percent complete, earned revenue, budget consumption or automatic scope change is calculated. Supported declared observation units are squares, sqft, linear_ft, count, each, m2, m and bundles; count/each quantities must be whole.

Planned material observations retain the exact original receipt/line identity and unit from the approved plan. Used, wasted and returned quantities are separate. Used plus wasted is compared with the original declared requirement. Excess observations remain recorded exactly and require explanation; they are not clamped or rejected merely to match a plan. Unplanned material descriptions, quantities, units and dispositions remain separate from approved lines rather than being silently matched or ordered. Arithmetic retains up to ten decimal places.

A field returned-material observation is not a supplier receipt or a Phase 4D return authorization. Field observations create no warehouse transaction, stock availability/value, payable credit, job actual cost or GL entry.

Blockers distinguish safety, access, weather, materials, scope and other observations. Open blockers require follow-up for review, and acceptance explicitly acknowledges that they remain open. A resolved declaration requires actual resolution text and private proof. An open blocker does not prevent recording actual facts or a zero-work day. Weather and site details are operator declarations; no weather provider, automatic safety assessment or permit verification is inferred.

## Retained differences and supervisor review

The submitted assessment retains original-source identity and the exact then-current plan revision/effective version, canonical job and declared actual crew version/hash. It visibly flags changed/cancelled or pending plans, archived jobs, different/inactive actual crews, different timezones, dates/times outside the original plan, retrospective actual attendance, excess material use/waste and unplanned materials.

Differences require an explicit explanation. Accepting them additionally requires current field:review-exceptions authority; ordinary capture/submission can still record genuine facts. The actual crew must be a declared crew in the canonical job branch. Its inactive status or mismatch is reviewed as historical context rather than silently substituting the planned crew. No new crew reservation is created.

A different current permitted supervisor must acknowledge the exact submitted hash. Job, plan, crew or selected private evidence changes between submission and acceptance force explicit revision and resubmission. Remaining open blockers require their own acknowledgment. Both mutation and exact replay recheck current grants and branch visibility. Conflicting command-key reuse returns a deterministic conflict before interpreting the stored result.

## Corrections and private evidence

Accepted facts cannot be edited or voided directly. An explicit correction becomes a draft while its prior accepted version remains effective. Discard restores those exact accepted facts, review and evidence while preserving every intermediate version. Independent acceptance replaces the effective version atomically. Only never-accepted drafts/reviews may be voided.

Private daily photos/documents and optional blocker proof select immutable job-owned versions. At least one daily private evidence version is required for supervisor review. All selected evidence must be current, active, clean and byte/hash consistent at submission and acceptance. Quarantined, stale or missing proof cannot pass. A newer version requires explicit draft reselection. Accepted historical evidence remains retained after later file changes; the original approved plan's historical proof is not replaced with today's documents.

The interface shows planned versus actual intervals, scope, work notes and quantities, material differences, site/blocker details, review flags/context, private hashes, prior effective facts and immutable history. Mobile checks cover these views. Lost responses freeze the form and retry the original command key. No private records are stored in browser persistence. Offline synchronization and external report distribution are not part of this slice.

## Storage, permissions and API

Migration 021 adds field_record, field_version and field_command with forced row-level security. Readiness now validates **67 scoped runtime tables** and immutable-table privileges. Composite source links retain canonical tenant/entity/branch/job/plan/version lineage. The active daily identity index provides a second duplicate guard. Commands serialize on the source plan, check current database-owned membership and use optimistic revisions with atomic root/version/command writes. Missing or corrupt effective accepted history fails closed.

Reads:

- GET /v1/field — limit/afterId
- GET /v1/field/sources — immutable approved historical work-package versions, limit/afterId
- GET /v1/field/:id
- GET /v1/field/:id/versions — limit/afterVersion

Commands:

- POST /v1/field — planId, sourceVersionId and data
- PATCH /v1/field/:id — draft data
- POST /v1/field/:id/{submit,accept,reject,revise,discard,void}

Authentication, same-origin CSRF and Idempotency-Key are required; existing records also require If-Match. Acceptance includes reason, exact sha256 and acknowledgeOpenBlockers. Field grants are read/write/submit/review/review-exceptions/void/export, plus production/commercial/job/material/delivery/private-document read dependencies. Coherent export additionally requires field:export.

## Recovery and verification

Daily manifests join the same exported PostgreSQL snapshot as all prior module manifests and the dump. They reproduce normalized actual facts and calculations, original approved source hashes, exact recorded plan/crew context versions, selected private bytes, accepted review rules, contiguous immutable history and exact command results. Drafts with unfinished arrivals remain recoverable; acceptance rules are not incorrectly imposed on drafts.

A real isolated dump/restore preserves accepted work quantity 3.5 while an unreviewed correction proposes 2. Original update replay remains idempotent, original/restored manifests match, and 3.5 remains effective after restore. A new independent supervisor acceptance can then replace it with 2. Private evidence, original scope and intermediate history remain retained.

Nineteen focused tests cover original/historical approval, exact actual elapsed/quantity calculations, zero-work blockers, cancellation/changed context, independent hash review, exception and blocker authority, real parallel duplicate capture, corrections/discard/frozen identity, private evidence gates, unfinished/future attendance, blocker follow-up/proof, excess/unplanned materials, current scope/replay grants, no-op authorship, atomic rollback, invalid packages/units/counts/overlaps, archived/inactive historical facts, coherent recovery, conflicting-key determinism and corrupt effective history.

Seven actual Chrome workflow groups verify pre-capture original-scope guidance, historical approved scope after cancellation, actual Texas-local attendance and work/material observations, private proof, lost committed response/retry, escaped text, supervisor exception acknowledgment leaving the blocker open and plan cancelled, mobile/history, pending correction/discard and CSRF/logout denial.

Independent read-only review found conflicting accept-key handling and future attendance grace issues. Both were corrected, regression-tested and rechecked. A suggested pre-capture scope guidance improvement was also implemented and verified. The reviewer reported no outstanding findings.

The preserving preview applies additive migration/grants only. No example field records, approved work packages or business fixtures were inserted. All prior canonical, document/private-byte, commercial, purchasing, receipt, delivery-case and production history hashes match the Phase 4E baseline. Accounting and prior workspaces remain available. Public build scan covers 46 files and excludes private configuration/fixtures/source routes/internal rollout records. Final full-suite counts are retained in the verification report.

Evidence: [verification](phase4f-verification.json), [browser](phase4f-browser-verification.json), [restore](phase4f-restore-verification.json), [preview](phase4f-preview-login.json), [preservation](phase4f-preview-preservation.json), [public build scan](phase4f-public-build-scan.json).

## Effects and remaining gates

No canonical job completion/state change, plan/crew booking change, actual dispatch/notification, stock movement/value/allocation, payable time/payroll, compensation, supplier settlement, job actual cost, invoice/revenue, GL entry or QuickBooks synchronization occurred. A recorded safety blocker remains operational evidence; acceptance is not clearance to resume work.

Production identity/scanner/company authority, real site/field validation, live supplier access/spending policy, deferred P3F real-source qualification and complete pilot/release acceptance remain open. This phase is development verified and production unreleased.

Next proposed development: [Phase 4G — production progress, punch lists and closeout review](PHASE-4G-NEXT-SLICE.md).
