# ROOF ERP — research, source assessment, and gap analysis

October 16, 2026 · US-first scope confirmed by sponsor

## What this investigation establishes

The workspace contains meaningful roofing and accounting research and two runnable software foundations. The main ROOF application is documented as a synthetic browser-based accounting demonstration. The separate calculation backend implements selected bounded estimating operations. Neither is documented as a complete production ERP.

This investigation reviewed the project overview, prior master prompt, production specification, architecture, API contracts, operations plan, Sage architecture/SDK/schema summaries, Roof Wizard capability catalog and backend documentation, Roofr behavior contracts, RoofSnap findings, Arrow validation, TRT package instructions, and QuickBooks inventory metadata. It inspected selected structured inventories and current official vendor sources. It did not inspect every recovered function, run every vendor product, verify every competitor feature, audit live company books, or execute the application test suites during this documentation task.

The resulting specification is comprehensive at the capability-family level. Exhaustive dialog-by-dialog or function-by-function parity remains a separate Phase 0/active-module investigation. Preserve that distinction: 200,000 method definitions do not mean 200,000 accounting features, and a shipped table does not establish a business rule.

## Sponsor decision incorporated

The first rollout targets the US. Sage 50 remains a major complexity benchmark; other accounting products must remain in the comparison. The sponsor specifically asked that Sage not be discounted in favor of QuickBooks familiarity. Accordingly, the specification includes broad GL, journal, inventory, allocation, recurring, period, reconciliation, and reporting depth, while separating country localization.

The exact current operating ledger, US states, entity structure, payroll provider, accounting policies, source-company files, and migration scope remain unknown. US-first is not a decision to use QuickBooks as the new core. The build/buy/integrate gate remains explicit.

## Local evidence ledger

| Evidence | Observed scope | Useful contribution | Limit / disposition |
|---|---|---|---|
| [Existing project overview](../README.md) | Synthetic React/Vite application, deterministic USD engine, stated 22-test prior result | Executable financial slice, job workspace, precise known fixture | Prior test claims were read, not rerun here; no production API/identity/shared ledger |
| [Prior master prompt](../ROOFING-ERP-MASTER-PROMPT.md) | Broad roofing/finance brief, version 1 | Preserve product ambition and financial controls | Expanded by version 2; retain historical file |
| [Production specification](../docs/PRODUCT-SPECIFICATION.md) | Personas, decisions, requirements, metrics | Existing contract and unresolved assumptions | Requirements are not implementation evidence |
| [Architecture](../docs/ARCHITECTURE.md) | Demo versus production; custom/ERP evaluation | ACID boundary, modular monolith, one-ledger authority | Stack and weighted candidate scores are proposals |
| [Domain model](../docs/DOMAIN-MODEL.md) | Policies, postings, fixtures | Terminology and reconciliation invariants | SQL/schema coverage remains partial |
| [API contracts](../docs/API-CONTRACTS.md) | Financial command and integration semantics | Idempotency, revisions, authority, outbox | Proposed HTTP endpoints are not established live services |
| [Operations](../docs/OPERATIONS.md) | Security, recovery, migration acceptance | Restore/cutover gates | Reliability targets are unproven planning assumptions |
| [Sage research index](../artifacts/sage-50/README.md) | Canadian Sage 50 Quantum 2026 Trial; reconstruction and SDK | Deep accounting concern discovery | Not original source, verified rebuild, or US tax/payroll engine |
| [Sage architecture](../artifacts/sage-50/reports/architecture.md) | Ledger/journal classes, project allocations, bank structures, SDK | Source anchors for GL/AP/AR/payroll/inventory/project review | Static posting fragments do not prove transaction correctness |
| [Sage table inventory](../artifacts/sage-50/structure/tables-CAN-33101.csv) | 392 verifier tables | Structured completeness checklist | No live company database examined |
| [Sage field inventory](../artifacts/sage-50/structure/fields-CAN-33101.csv) | 5,873 verifier fields | Field-level discovery and mapping | Historical schema declaration, not required new schema |
| [Sage SDK member catalog](../artifacts/sage-50/inventory/sdk/sdk-api-documentation-members.csv) | 2,340 documented entries per research report | Public SDK concepts/parameter discovery | SDK examples and internal reconstruction have different provenance |
| [QuickBooks MSI properties](../artifacts/quickbooks/inventory/msi-Property.json) | ProductName QuickBooks; ProductVersion 34.0.4007.3401 | Exact extracted package metadata | Does not establish edition, installed license, or complete recovery |
| [QuickBooks MSI feature inventory](../artifacts/quickbooks/inventory/msi-Feature.json) | Installer feature declarations | Package component follow-up | Installer components are not a verified functional feature map |
| [Roof Wizard index](../artifacts/roof-wizard/README.md) | Broad recovered corpus and documented collection gaps | Geometry/estimating source anchors | Recovered function counts do not prove runtime parity |
| [Roof Wizard catalog](../artifacts/roof-wizard/docs/FEATURE-CATALOG.md) | 169 capability groups across 19 modules | CAD, quantities, metal, reports, setup, solar scope | Catalog explicitly distinguishes version and runtime uncertainty |
| [Calculation backend](../roof-backend/README.md) | Fifteen documented bounded operations | Unit, geometry, split, rate, and quote primitives | No complete roof solver, production persistence, nesting, or authenticated service |
| [Roofr report](../artifacts/roofr/README.md) | Browser observations and delivered client analysis | Job-centered workflow, catalogs, proposals, automations | Private server and full financial formulas outside evidence |
| [Roofr contracts](../artifacts/roofr/BEHAVIOR-CONTRACTS.md) | Original adaptation requirements derived from evidence | Preview/commit, versioning, automation idempotency | Proposed target behavior, not recovered vendor backend |
| [RoofSnap report](../artifacts/roofsnap/README.md) | Observed UI and client evidence | Measurement prerequisites, drawing revisions, office catalogs, document settings | Remote measurement/pricing service internals absent |
| [Arrow validation](../artifacts/arrow/VALIDATION.md) | Reconstructed C#/XAML and observed empty application | Measurement/PDF/vector/scale investigation | Loaded-drawing end-to-end outcomes not established |
| [TRT kit instructions](trt-speed-kit/START-HERE.md) | Narrow takeoff engineering package | Queue persistence, worker isolation, checkpoints, performance objectives | Current TRT server source is a separate dependency; under-30-minute goal unproven |

## Sage accounting depth translated into original requirements

The [Sage architecture report](../artifacts/sage-50/reports/architecture.md) identifies invoice, purchase, receipt, payment, general-journal, payroll-journal, inventory-ledger, project-ledger, and allocation models. It also identifies account, journal/tax/project, bank reconciliation, recurring transaction, and queue-related table families. These are useful prompts for design inquiry, not instructions to copy a legacy architecture.

| Source concern | Roofing ERP requirement | Required verification |
|---|---|---|
| General journal and project allocation | Controlled journals with job/cost-code allocations | Balance, allowed dimensions, reversal, period, approval |
| Sales and customer receipts | Contract billing, deposits, multiple payers, cash application | Invoice/deposit/AR/settlement reconciliation |
| Purchases and supplier payments | Receipts, bill matching, retainage, credits, controlled disbursement | GRNI/AP/payment clearing and failure recovery |
| Inventory ledger | Location quantities, consumption, valuation, returns | Quantity/value/GL tie-out and late-cost behavior |
| Project budgets and balances | Frozen original budget, forecast revisions, actuals and commitments | No double counting; explain margin bridge |
| Payroll journal and native payroll boundary | Provider inputs/results and job labor/burden allocation | Gross/net/liability/funding reconciliation |
| Recurring transaction families | Scheduled drafts, approved recurrence, exceptions | Duplicate prevention and schedule/version controls |
| Bank reconciliation structures | Imported evidence, matching, reviewer cutoff, corrections | Explained zero difference and no duplicate economic event |
| Verifier schema and dictionary | Migration/source completeness checklist | Every relevant field gets a mapping or disposition |
| SDK documentation and examples | Evaluate supported external interfaces | Version/edition/access and sandbox round-trip proof |

For each active module, sample relevant source paths at the behavior level and create independent fixtures. Record unresolved decompiler ambiguity. Avoid copying unusual numeric behavior into production merely because a recovered helper used it; define the new product policy and test it explicitly.

## Current external source review

The following primary pages were retrieved during this task. They support scoped vendor-described capability statements, not independent performance or financial correctness claims. Plan entitlement, region, add-ons, APIs, contractual access, price, and implementation effort were not verified.

| Source | Supported finding | Consequence for ROOF |
|---|---|---|
| [AccuLynx feature catalog](https://acculynx.com/features/) | Describes CRM, measurement ordering, estimating, photos, production scheduling, supplier ordering, permits/supplements/mortgage checks, portal, job costing, commissions, QuickBooks integration, and multiple locations | These are baseline evaluation scenarios; add deeper financial controls and continuity into the roofing workspace |
| [QuickBooks Desktop Enterprise contractor job costing](https://quickbooks.intuit.com/desktop/enterprise/industry-solutions/contractor/job-costing/) | Describes estimates, expenses, billing, job reporting, commitments, and WIP reporting | Include unassigned costs, estimate-to-actual comparison, commitments, and WIP in vendor demonstrations |
| [Sage Intacct commitments help](https://www.intacct.com/ia/docs/en_US/help_action/Construction/commitments/commitments-basics.htm) | Documents supplier/subcontract commitments, conversion to bills, and retainage withholding/release | Procurement and subcontract controls must preserve obligations, billing, and release separately |
| [Acumatica construction platform](https://www.acumatica.com/cloud-erp-software/construction-management/) | Describes a broad suite spanning construction finance, projects, field activity, payroll, inventory, equipment, service, and planning | Compare complete operating workflows and implementation modules, rather than a CRM-only checklist |
| [Intuit job-cost setup guidance](https://quickbooks.intuit.com/learn-support/en-us/help-article/job-costing/track-job-costs-quickbooks-desktop/L2X01vi47_US_en_US) | Search-returned excerpt connects detailed items and job assignment to costing reports | Validate mappings and unassigned cost controls; excerpt-level evidence only in this pass |

The Sage web search mixed US Sage 50 and Canadian Sage Accounting results. Those are different products/regions. This investigation does not use that mixed result to validate Canadian Quantum functionality. The local Canadian evidence remains explicitly scoped. Likewise, QuickBooks Desktop Enterprise, QuickBooks Online Advanced, Intuit Enterprise Suite, Sage 50, and Sage Intacct are separate candidates.

The [prior comparison](../COMPETITIVE-RESEARCH.md) and [exact-edition matrix](../docs/COMPETITOR-MATRIX.md) preserve additional research on NetSuite, Xero, FOUNDATION, Vista, ERPNext, Odoo, and adjacent systems. Those sources were not all revalidated in this task. Require current edition/module documentation before selection or implementation of a connector.

## Competitive evaluation without invented scores

Use the same synthetic scenario set for each shortlisted vendor/foundation. Record demonstrated native, demonstrated add-on, configurable, custom work, unsupported, or unverified. A public feature list is vendor-described evidence; a live demo is observed behavior; neither automatically establishes our exact configuration's production readiness.

Weight financial integrity/close 20; roofing/restoration 20; construction costing/WIP/billing 15; multi-entity 10; purchasing/inventory 10; workforce/payroll 5; reporting/integration 10; usability/migration 5; total ownership/support 5. Total 100. Set scores only after comparable evidence. Include disqualifying controls independently of the weighted score.

Compare at least: residential deposit/completion; partial PO/return; insurance split payer/supplement; commercial SOV/retainage; payroll allocation; bank settlement with fees; closed-period correction; duplicate provider retry; migration/open-item tie-out; and restore/export. Request the source-to-journal audit trail, permission rejection, correction path, and exit format in each evaluation.

The proposed differentiator is connected roofing evidence and explainable financial control. That is a product hypothesis. AccuLynx already describes broad roofing features; Acumatica already describes broad construction ERP coverage. ROOF must demonstrate its practical advantage rather than declare these capabilities unique.

## Most consequential gaps

1. Production identity, authorization, database transactions, private attachments, and multi-user concurrency are not established by the browser demo.
2. The takeoff primitives do not implement the complete geometric/quantity/optimization pipeline; current TRT source availability remains unresolved.
3. Sage/QuickBooks research does not supply a verified original financial core or US statutory package.
4. Existing reports describe unsupported provider payments, payroll, banking, supplier, signature, and financing connections; each needs access and reconciliation.
5. Company operating facts, policies, volumes, source data, migration cutoffs, and staffing are unknown.
6. Full feature-by-feature parity and module-level source review remain substantial follow-up work; the requirement register is a structured baseline rather than proof of exhaustive recovery.
7. Reliability, security, performance, AI accuracy, migration, and close claims require independent evidence in the target deployment.

## Source-use and engineering policy

Preserve hashes, version, path, symbol/line references, and reconstruction labels. Keep vendor-distributed SDK examples separate from decompiled internals and original project code. The presence of recovered material in a workspace does not establish redistribution rights or an open-source license. Prefer independently specified behavior and original implementation; validate rights before importing or distributing third-party material.

Maintain a source-disposition ledger during each active phase. Do not load raw atlases into production, expose debug tooling publicly, or include the entire artifacts tree in deployment. Keep research in a protected evidence context and publish only intended product artifacts.

## Research completion boundary

This pass is complete as a grounded master-planning investigation: it reconciles the available project foundations, current representative vendor evidence, source limits, requirements, and rollout strategy. It does not complete the future exhaustive parity study, product implementation, professional policy review, provider procurement, or production validation. Those are explicit deliverables of the phased plan.
