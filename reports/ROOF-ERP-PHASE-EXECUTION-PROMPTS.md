# ROOF ERP — phase-specific AI execution prompts

October 16, 2026 · Companion to [master specification](ROOF-ERP-MASTER-BUILD-PROMPT-V2.md)

Use the common contract plus one phase prompt at a time. Resolve product design and implementation approval under the development workflow before coding. These prompts define future work; they do not assert that the phase has been implemented.

## Phase crosswalk and scheduling

The older product specification used phases 0–4. This expansion uses P0–P11 to make release boundaries smaller. Old discovery maps to P0; old foundational finance maps primarily to P1/P5; old operational expansion maps to P2/P3/P4/P6/P7; old enterprise scope maps to P8/P9; old SaaS/AI scope maps to P10/P11. Requirements take precedence over the numeric resemblance of phase labels.

Phase order expresses dependencies. After P0/P1, approved design work can overlap where contracts are stable. For example, P5 financial design can proceed during P2/P4; P3 worker reliability can proceed separately from sales UI. Do not treat concurrency as permission to bypass testing or production prerequisites.

There is no committed calendar estimate because company scope, team, budget, provider access, and architecture are not yet known. Estimate each phase after decomposition. Include discovery, engineering, QA, business review, security/operations, migration rehearsal, training, external waiting time, and contingency. Distinguish engineering effort from elapsed schedule. Do not promise a full mature ERP in weeks based on generated-code volume.

## Common execution contract — prepend to each phase

You are implementing the selected phase of ROOF ERP. Read the master specification, research assessment, current requirement register, repository instructions, and relevant existing code. Preserve the US-first scope and Sage-informed accounting depth. Treat source reconstructions as evidence with explicit limits.

First report: current state; phase outcome; impacted requirement IDs; assumptions; blockers; proposed design; data/API contracts; accounting/permission effects; and verification. Ask only for decisions that block dependent work. Prepare the concrete design/plan before requesting implementation approval where the development workflow requires it.

After approval, deliver a complete supported vertical slice. Use real persistence and authorization wherever the release claims them. Every state-changing command needs valid authority, input validation, concurrency semantics, and an audit path. Financial commands need idempotency, approved policies, exact arithmetic, atomic persistence, and correction behavior.

For each requirement, record planned design, implemented revision, acceptance IDs, test evidence, business reviewer, rollout state, and remaining limitations. Provide operator instructions and a reconciliation pack. Do not update status to verified without running the relevant checks. Do not deploy, send messages, move funds, or migrate live books without applicable authorization.

## P0 — evidence, discovery, policy, and architecture decision

Investigate the available ROOF, calculation backend, TRT kit, Sage, QuickBooks, Roof Wizard, Roofr, RoofSnap, and Arrow materials. Inventory evidence by provenance and confidence. Turn each relevant accounting family into atomic requirements and examples. Classify every inspected source family as relevant, duplicate/generated, infrastructure, country-specific, obsolete, or unresolved.

Confirm actual US entity/state footprint, job mix, current accounting systems, providers, reporting basis, contract policies, roles, volumes, migration scope, and launch constraints. Establish baseline metrics for estimate time, missed costs, days to invoice, collection time, close duration, field capture, and support burden. Preserve unknown values rather than inventing a company profile.

Compare original core, ERP extension, and operations-first integration with fixed scenarios. Deliver exact candidate editions/modules, access/licensing questions, weighted evidence, nonnegotiable control failures, and a recommended architecture decision. Define the first pilot slice and authority matrix.

**Required outputs:** source inventory, feature dispositions, atomic backlog, decision register, policy register, current-state diagram, architecture decision, metric baselines, pilot charter, provider dependency list, and active-phase design proposal.

**Exit:** sponsor/controller/operations accept the pilot scope and architecture; no unresolved authority ambiguity; all unknowns that could block P1 are assigned. An unconfirmed ledger replacement decision blocks authoritative posting, not operations design.

## P1 — shared platform, identity, master records, and audit

Implement selected production platform boundaries: identity, scoped roles, tenant/entity/branch model, private files, audit, canonical customer/property/building/roof/job records, and versioned configuration. Preserve the demo as synthetic or clearly separate its storage from the production service.

Create isolated environments, migrations, backup configuration, secrets handling, health checks, and observability. Define financial command infrastructure without prematurely implementing all subledgers. Use a nonowner runtime database role and prove cross-tenant reference rejection.

**Required outputs:** schema and grants, authenticated API, private file pipeline, role matrix, audit explorer, seed fixtures, environment/runbook, first restore check, and negative-access evidence.

**Exit:** authorized users can create and retrieve canonical records; unauthorized API/object/export accesses fail; revoked sessions lose access; audit identifies actual actors; backup restoration demonstrates coherent records/files. No live accounting claim is made yet.

## P2 — CRM through signed contract and frozen budget

Implement lead intake, deduplication, ownership, appointments, inspection, catalog/assembly versions, simple estimates, pricing review, proposal generation, signature-provider sandbox, accepted contract, and budget handoff. Keep source data and document snapshots linked.

Use manual or validated provider measurements initially. Require explicit units and product coverage. Distinguish markup/margin, alternatives, deposits, financing approval, and actual funding. Add communication drafts and opt-out handling; test any enabled sends only within approved recipient/provider scope.

**Required outputs:** complete lead-to-job workflow, version comparison, signature evidence, budget freeze, role tests, pricing fixtures, and salesperson/estimator training flow.

**Exit:** a representative job can be sold with reproducible scope and pricing; later catalog edits cannot rewrite the accepted terms; lost/expired/changed offers behave correctly; pipeline movement creates no accidental journal entry.

## P3 — trustworthy takeoff and reliable calculation delivery

Inspect the actual TRT repository if supplied and integrate its owned pipeline through a versioned API. Use the speed kit as evidence for queue, checkpoint, telemetry, and measurement work. Independently assess selected backend primitives before reuse; preserve unresolved geometry and rounding limits.

Implement supported source ingestion, calibration, roof sections, quantities, rule provenance, manual correction, durable operations, cancellation, resumption, and accepted-result versioning. Isolate large or malformed work. Define a workload envelope and known-result reference projects.

**Required outputs:** calculation contracts, geometry fixtures, persistent worker operations, step timings, supported-domain documentation, revision-impact review, failure recovery evidence, and a benchmark report including review effort.

**Exit:** selected projects meet accuracy tolerances and documented turnaround targets; worker death does not lose work; retries do not duplicate accepted results; unsupported cases are routed for review. Under-30-minute delivery is claimed only for workloads actually measured.

## P4 — procurement, production, field capture, and operational job control

Implement approved job handoff, cost codes, POs/subcontracts, deliveries, baseline stock movements where needed, crew schedule, readiness, field quantities/time/receipts, change requests, quality, punch work, and accepted completion. Connect original budget, commitments, received work, actual costs from the authoritative ledger interface, and cost-to-complete without double counting.

Provide English/Spanish field workflows and explicit offline queue/conflict states. Support a manual accounting exchange with reviewed reconciliation if the chosen financial implementation is not yet live. Do not label imported shadow totals as authoritative books.

**Required outputs:** one full operational job, forecast/margin bridge, missing-cost exceptions, field sync evidence, PO/receipt/return fixtures, readiness override audit, and production training.

**Exit:** a pilot job progresses from signed scope to accepted work with traceable quantities and costs; shortages/changes are visible; field drafts survive connectivity loss; original budget is preserved; operational completion is distinct from financial close.

## P5 — authoritative accounting or controlled ledger integration

Implement the architecture selected in P0. For an original core, deliver GL, periods, AP, AR, deposits, approved source events, journals, allocations, reversals, exact money, immutable posting, control-account reconciliation, and trial balance. For an established ledger, deliver field authority, supported commands, stable mappings, correction/retry behavior, and reconciled exchange; do not create a competing hidden ledger.

Migrate existing numerical fixtures into real server/database verification. Test concurrent allocation, duplicate command, period/post race, changed approval, and cross-entity rejection. Run the first complete close with synthetic data and selected provider sandboxes.

**Required outputs:** posting/policy matrix, data constraints, command API, AP/AR schedules, GL reports, close evidence, correction runbook, and architecture-specific integration reconciliation.

**Exit:** source/subledger/GL reports reconcile; no unexplained controls; concurrency and atomicity proved in the target database; original posting preserved; full export/restore works. Live company books remain gated by migration and parallel-close acceptance.

## P6 — treasury, provider settlements, payroll, expenses, and commissions

Integrate selected bank, payment, and payroll providers. Implement reviewed payment intents, bank verification, gross/net settlements, fees, returns, refunds, chargebacks, payroll inputs/results, labor/burden allocations, expense deduplication, and versioned commissions.

Test unknown timeout, duplicated webhook, out-of-order status, provider outage, failed payment, revoked token, and bank change after approval. Preserve one intended economic effect and an owned exception queue. Payroll provider integration does not claim native tax calculation or filing.

**Required outputs:** provider contracts/entitlements, sandbox evidence, treasury roles, settlement reconciliation, bank close, payroll clearing, commission calculations, and recovery instructions.

**Exit:** approved intents can be reconciled through settlement and bank; failure recovery does not resend money; pay-run totals tie to job labor and liabilities; sensitive fields remain restricted. Production funds require the agreed treasury release gate.

## P7 — insurance restoration and commercial construction finance

Deepen claim/scope/supplement workflows, payer/debtor distinction, mortgage-check barriers, depreciation collection tracking, SOV, stored materials, retainage, progress applications, and approved recognition/WIP policies. Keep insurer scope, customer contract, earned revenue, invoice, and cash separate.

Use actual approved policy examples and representative jobs. Include partial/denied supplements, forecast revisions, loss contracts, disputed stored material, subcontract retainage release, and revisions across cutoffs. Do not implement recognition by copying a percentage formula without eligibility and review rules.

**Required outputs:** claim-to-contract reconciliation, complete supplement package history, commercial application, WIP workbook/report, policy evidence, and controller review.

**Exit:** residential insurance and commercial scenarios reconcile end to end; releases create no duplicate income/cost; WIP changes are explainable; pending scope never silently inflates posted revenue.

## P8 — inventory depth, service, warranty, equipment, and financial schedules

Implement selected valuation method, landed costs, cycle counts, replenishment, transfers, offcuts where validated, equipment assignments/rentals, service dispatch, repair orders, maintenance agreements, roof-asset history, and warranty claims. Add approved fixed-asset/prepaid interfaces or schedules where required.

Keep stock ownership, location, reservation, consumption, and valuation separate. Track callback cost without rewriting the installation job. Internal equipment recovery must reconcile without inflating companywide cost.

**Required outputs:** stock quantity/value tie-outs, movement/return fixtures, service profitability, agreement billing/recognition, warranty asset lineage, equipment readiness and expense allocation, and schedule reconciliation.

**Exit:** inventory subledger reconciles to GL; service/warranty work is operationally complete and financially traceable; late cost and returns behave correctly; maintenance prepayments do not automatically become earned income.

## P9 — enterprise structure, consolidation, and planning

Implement additional legal entities, branch policies, paired intercompany, group mapping, eliminations, selected FX, acquisition onboarding, budget scenarios, and 13-week cash forecasting. Preserve independent entity books and authorized group access.

Choose the supported ownership/consolidation complexity explicitly. Do not equate summed branch P&Ls with legal-entity consolidation. Forecasts must disclose uncertain insurance receipts, supplier terms, payroll timing, capex, and weather/production effects.

**Required outputs:** matched intercompany reconciliation, elimination journal evidence, group financial statements, FX fixtures, entity export, forecast backtest/scenario report, and access tests.

**Exit:** group totals trace through eliminations to valid entity books; no cross-entity unauthorized disclosure; ownership/FX limits documented; forecast errors and assumptions visible.

## P10 — evaluated AI assistance and optimization

Select high-value AI tasks using measured manual effort and available evidence. Prioritize extraction, scope comparison, financial explanations, close exceptions, collection drafts, margin risk, and scheduling suggestions. Use permission-filtered context and deterministic command tools.

Create labeled evaluation datasets with representative ambiguity, poor documents, multiple tenants, conflicting records, prompt injection, and denied actions. Measure task-specific error cost and reviewer burden. Roll out in suggestion mode, then consider narrowly bounded approved automation after evidence.

**Required outputs:** model/task cards, source-grounded UX, evaluation reports, cost/latency, reviewer outcomes, tool authorization tests, rollout policy, and kill switch.

**Exit:** each released task meets its approved thresholds and reduces measured work without compromising controls; financial arithmetic and action validation remain deterministic; no unsupported “autonomous accountant” claim.

## P11 — SaaS commercialization, scale, localization, and ecosystem

Implement repeatable tenant onboarding, entitlements, subscription-provider lifecycle, support grants, tenant exports, retention/legal holds, safe upgrades, capacity controls, incident support, and documented service commitments based on measured operation. Validate external developer/API use and commercial connector agreements.

Treat each added country as a separately validated localization package. Canadian Sage research can inform a Canadian design but cannot substitute for current professional/provider validation. Expand scale based on measured tenant workloads and isolation, not marketing targets.

**Required outputs:** onboarding/offboarding rehearsals, support/security ownership, tenant billing separation, restore and incident drills, capacity report, country package scope, export/exit proof, and release readiness decision.

**Exit:** independent tenants can operate within their entitlements and isolation; support and recovery are staffed and tested; commercial promises match measured capabilities; unsupported jurisdictions remain clearly unavailable.

## Standard phase completion report

Return: delivered behavior; requirement IDs; exact revision/environment; verification evidence; reconciliation totals; user acceptance; remaining gaps; provider/live-data status; rollout/recovery instructions; and next dependency. Keep “specified,” “implemented,” “verified,” and “released” separate. Never hide a partial phase behind a broad completion label.
