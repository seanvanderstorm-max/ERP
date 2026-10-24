# Phase 4E — production readiness and crew scheduling

October 18, 2026. Implemented for synthetic development under the sponsor's phased plan. Production rollout and company/pilot acceptance remain separate.

## Delivered workflow

The protected **Production** workspace contains declared crews and job production plans. Operators record crew capacity, skills, active status, explicit IANA timezone and availability windows. A plan selects a canonical job and branch crew, declares work packages and required skills, planned working intervals and capacity units, selects private scope/documents, declares material requirements and site prerequisites, and records any readiness exceptions. A different currently authorized member approves the exact submitted plan snapshot.

Crew capacity units are declared planning units. They are not inferred headcount, employee identity, licensed qualifications, payroll eligibility or subcontractor compliance. Crew management requires production:manage-crews in addition to production write authority. Updating capacity, skills, availability or active status must preserve every effective approved booking. The software does not silently make a crew larger or more available to fit an assignment.

Each plan's intervals have canonical UTC minute instants and an explicit IANA display/input timezone. The UI uses the existing timezone conversion rules: nonexistent clock times fail; repeated clock times require an explicit earlier/later selection. Each interval must have positive duration, fit a declared crew availability window and not overlap another interval in the same plan. End/start boundaries are half-open, permitting adjacent work. One interval supports at most 31 days; plans support up to 20 working intervals. Availability supports up to 100 intervals through the API; the current UI editor adds up to 20.

Required work-package skills must exist in the crew declaration. Simultaneous approved capacity cannot exceed the crew's declared capacity. An event sweep sums overlapping capacity across all effective plans, including plans whose mutable root is currently being revised or cancelled. Production commands serialize through an entity scheduler lock, so independent simultaneous approvals cannot both claim the final capacity. This is a deliberately coarse pilot scheduler; no enterprise-throughput or automatic optimization claim is made.

## Visible readiness and exceptions

Readiness retains the exact canonical job, linked commercial contract status, selected private scope and documents, accepted physical receipt versions/quantities, effective delivery case versions, declared material requirements, prerequisites and exceptions. The independent reviewer can inspect required versus usable quantities, source identities/revisions/hashes, physical damaged/rejected quantities, retained discrepancies, case resolutions, contract/legal status and prerequisite proof before approval.

Checks cover:

- Commercial authorization: a converted contract with actual legal acceptance. Synthetic or absent contract authority remains blocked unless explicitly overridden by an authorized reviewer.
- Scope: declared work packages supported by a current clean private scope version.
- Selected documents: explicitly selected current clean private job files.
- Materials: positive declared requirements against selected accepted physical receipt lines. Only usable received observations count; damaged-held and rejected quantities are excluded.
- Delivery discrepancies: unresolved accepted discrepancies, pending physical corrections and pending case corrections remain blockers. A resolved case must reference the current physical version or its explicitly reconciled source version.
- Site prerequisites: an explicit checklist, declared status, explanatory notes and current clean private proof. An empty checklist cannot imply site readiness.

Missing, stale or quarantined primary scope/prerequisite evidence becomes a visible blocker. An explicit exception identifies that check, records a reason and selects separate private evidence. Current clean exception proof and production:override authority are required at both submission and independent approval. A checklist status alone cannot bypass proof. Invalid cross-job evidence, retired/unavailable sources and corrupt bytes remain hard failures. Exceptions cannot bypass crew capacity, skills, availability or the archived-job approval gate.

Material requirements compare operational observations only. They do not reserve warehouse stock, establish field inspection, guarantee onsite usable availability, change the order or consume quantities across production plans. Supplier acknowledgment is not physical delivery. Private documents and declarations are reviewed human evidence, not automated verification of engineering, permit or legal compliance. The UI labels these boundaries explicitly.

## Approval, revisions and cancellation

Drafts progress through in_review to approved. The approver must differ from the latest actual data preparer, hold current source/action authority and acknowledge the exact submitted hash. No-op saves preserve actual preparer attribution. Job/source/crew evidence and readiness are rechecked at submission and approval; changes require an explicit revision and resubmission. Archived jobs cannot receive a new production approval.

Approved plans must be explicitly revised before editing. Their previous effective approved snapshot retains the original crew and intervals while the revision is pending. Reassignment releases the old crew reservation and books the new crew only when a fresh independent approval replaces it atomically. Discard restores the original approved contents/review and reservation, preserving intermediate history.

Cancellation is an explicit requested change to a previously approved plan. It receives its own independent exact-hash approval. Requesting or submitting cancellation does not release capacity. Approval changes the effective plan to cancelled and releases it. An archived job's existing schedule can still be cancelled through this review path. Cancelled plans are terminal in this slice; creating another plan preserves that cancellation history.

## Private evidence and UI

Scope, work documents, site prerequisite and exception proofs select immutable versions belonging to the canonical job. Clean/current status, retained bytes, SHA-256 and version identity are checked. New versions need explicit reselection. Accepted history retains original private evidence even after later changes. Production scanning remains unconfigured in the preserving preview; isolated tests use the labelled synthetic PNG scanner only.

The interface includes local-time interval editing, declared skills, work packages, material/prerequisite/exception forms, visible current readiness, pinned source inspection, independent review, previous effective reservations and immutable history. Lost command responses lock the form and replay the original key. Switching the canonical job resets the interval editor and source selection. Removing a work package synchronizes its displayed skills to the remaining package; material placeholder selection clears safely. Mobile history and underlying proof summaries remain readable without horizontal overflow.

## Persistence, permissions and API

Migration 020 adds production_record, production_version and production_command with forced row-level security: **64 scoped runtime tables** in total. production_record stores crew/plan roots; immutable version and command tables retain every change and exact result. Runtime cannot update/delete history. Canonical job/branch/crew links remain server-owned. All mutations use database-owned current membership/grants, branch checks, optimistic revisions, stable idempotency and atomic root/history/command writes. The entity scheduler lock serializes all production mutations; bounded retries handle serialization/deadlock failures.

Reads:

- GET /v1/production — optional kind=crew or plan; limit/afterId pagination
- GET /v1/production/:id
- GET /v1/production/:id/versions — limit/afterVersion
- GET /v1/production/:id/readiness

Commands:

- POST /v1/production — kind, branchId, jobId (null for crew), data
- PATCH /v1/production/:id — crew update or plan draft data
- POST /v1/production/:id/{submit,approve,reject,revise,discard}

Authentication, same-origin CSRF protection and Idempotency-Key apply. Existing records require If-Match. Approval includes reason and exact sha256. Production grants are read/write/manage-crews/submit/approve/override/export, with job, contract, purchasing, physical receipt, delivery case and private document read dependencies. Coherent recovery additionally requires production:export.

## Recovery and verification

Production manifests join the same exported PostgreSQL snapshot as the dump and all prior module manifests. They reproduce normalized crew/plan data, immutable versions/commands, effective reviewed plans, pinned crew versions, physical receipt/case sources, required/usable calculations and actual private bytes. Current effective crew bookings are checked against current crew capacity, availability and skills. Missing/corrupt effective history fails closed instead of freeing a reservation.

A real isolated dump/restore preserves an approved schedule with a pending later reschedule. Original command replay remains idempotent, manifests match, and the original approved interval remains booked after restore. The preview database is never reset by test fixtures.

Seventeen focused tests cover exact readiness, clean evidence/overrides, independent hash review, real concurrent approvals, pending revisions/discard, reviewed cancellation, safe crew changes, changed evidence, damaged/rejected exclusion, live permissions, no-op attribution, atomic history rollback, interval boundaries, coherent restore, approved crew reassignment, archived-job cancellation and corrupted effective history. Root tests retain Texas timezone nonexistent/repeated-time coverage used by the UI.

Eight actual Chrome workflow groups cover crew declaration, evidence/material/checklist selection, committed-response loss and retry, independent Texas-local schedule approval, mobile/source/history inspection, pending reschedule/discard, reviewed cancellation and CSRF/logout. Additional browser regressions verify job reset, removed work-package skills and empty material placeholder handling. Independent review identified five issues across override handling, source visibility, interval reset, empty material selection and skill synchronization; all were fixed and rechecked.

Preserving-preview checks verify admin login, empty crew/plan state without fixture insertion, prior workspaces, accounting, readiness and logout. All prior record/private-byte/history hashes match the Phase 4D baseline. The public build scan covers 45 files and excludes private environment, fixtures, source routes and internal rollout documents. Final regression totals are retained in the verification report.

Evidence: [verification](phase4e-verification.json), [browser](phase4e-browser-verification.json), [restore](phase4e-restore-verification.json), [preview](phase4e-preview-login.json), [preservation](phase4e-preview-preservation.json), [public build scan](phase4e-public-build-scan.json).

## Effects and remaining gates

No actual crew/customer/supplier notification, dispatch, field event, stock movement/allocation/value, payroll, compensation, subcontractor settlement, job actual cost, payment, GL posting or QuickBooks synchronization occurred. Planning does not update canonical job state or accepted budgets. Production readiness remains declared/reviewed operational evidence.

Live company authority, production identity/scanner, supplier integration/spending policy, deferred P3F real-source qualification, actual site/field validation and full pilot/release acceptance remain open. This phase is development verified and production unreleased.

Next proposed development: [Phase 4F — field execution and daily production records](PHASE-4F-NEXT-SLICE.md).
