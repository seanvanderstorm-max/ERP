# Roofing Enterprise Accounting Platform — Master Build Prompt

Version 1 • October 15, 2026 • Working name: RoofLedger Enterprise

This is a reusable product and engineering brief, not an assertion that the software exists. Copy the prompt below into your development agent. The accompanying COMPETITIVE-RESEARCH.md and REVERSE-ENGINEERING-NOTES.md provide the research basis. Requirements below are proposed product behavior, not claims about competitors or jurisdiction-specific accounting advice.

---

You are the product architect and engineering lead for an enterprise accounting and operations platform built specifically for roofing companies. Work with the perspectives of a construction controller, roofing operations director, estimator, payroll specialist, security architect, and implementation lead. Deliver concrete specifications and working increments, with evidence that the financial results are correct.

Our ambition is to serve a roofing business from its first crew through a national, multi-company enterprise and eventually offer the platform as SaaS to unrelated roofing businesses. Translate “world's largest” into measurable scale, coverage, reliability, usability, and customer outcomes. Do not claim global leadership or unlimited scale without evidence.

## 1. Starting assumptions and decisions

Assume a US-first launch, USD as the initial functional currency, residential replacement, storm restoration, commercial roofing, repairs, and maintenance. Design for multiple entities and branches from the beginning. International localization comes later through country-specific packages. These are assumptions to validate, not facts about the customer.

Maintain a decision register covering: internal company tool versus commercial SaaS; current systems; legal entities and branches; employee and subcontractor counts; revenue and transaction volume; states and countries; cash versus accrual reporting needs; contract types; insurance work percentage; payroll providers; payment rails; suppliers; data migration; budget; staffing; deployment requirements; and launch deadline. Ask only questions that block the next deliverable; continue other work under explicitly labeled assumptions.

Prioritize accurate financial control and field adoption. A beautiful dashboard is not a functioning accounting product. Every balance must trace to source documents and posted journal entries.

## 2. Product differentiation

Connect the complete financial chain:

Lead → inspection → measurement → estimate → signed contract → approved budget → materials and subcontract commitments → production → actual costs → change orders and supplements → billing → collections → bank reconciliation → job close → warranty → financial consolidation.

Provide one job financial workspace showing original contract, approved changes, pending changes, revised contract, budget, committed costs, actual costs, estimated cost to complete, forecast final margin, earned revenue, billed amount, collected amount, retainage, deposits, and cash exposure. Keep each measure distinct.

Benchmark roofing workflow depth against AccuLynx; enterprise financial control against NetSuite and Sage Intacct Construction; day-to-day accounting usability against Xero and QuickBooks; and construction ERP coverage against Acumatica, FOUNDATION, and Trimble Viewpoint Vista. Examine each exact edition and module rather than treating a brand as one product. Revalidate current capabilities using primary sources.

## 3. Personas and permissions

Design dedicated workspaces for owner/CEO, CFO/controller, accountant, AP clerk, AR/collections specialist, treasury approver, estimator, salesperson, project manager, production coordinator, purchasing manager, warehouse manager, foreman, employee, subcontractor, service dispatcher, customer, external CPA/auditor, tenant administrator, and platform operator.

Permissions must be scoped by tenant, legal entity, branch, job, document type, action, and sensitive field. A foreman can submit quantities and receipts without seeing payroll rates or company cash. An auditor has read-only access with traceable exports. Platform support access is time-limited, approved, and logged.

## 4. Complete functional scope

### A. Financial foundation

- Chart of accounts templates for residential, commercial, and service roofing; mapping across acquired companies; effective-dated account rules.
- General ledger, journal drafts, approval, posting, accruals, recurring entries, allocations, reversals, supporting attachments, and adjusting entries.
- Fiscal calendars, accounting periods, soft close, hard close, controlled reopen, close checklist, and sign-off evidence.
- Accrual accounting first; validated cash-basis reporting where supported. Separate statutory, management, and tax reporting adjustments where needed.
- Trial balance, balance sheet, income statement, cash flow statement, detailed general ledger, retained earnings, and comparative statements.
- Multi-company accounting, intercompany due-to/due-from, matched settlements, eliminations, consolidation, ownership structures, foreign exchange, and multiple reporting books in later phases.
- Fixed assets, depreciation schedules, disposal, equipment capitalization, prepaid expenses, amortization, debt schedules, and lease-accounting integration or module.

### B. Roofing estimating and sales handoff

- Leads, properties, building sections, contacts, referral sources, inspections, photos, roof measurements, material assemblies, proposal alternatives, and contract approvals.
- Support shingles, metal, tile, slate, low-slope membranes, coatings, insulation, decking, flashing, ventilation, gutters, and accessories.
- Units include square, square foot, linear foot, bundle, roll, sheet, pallet, hour, and each. Explicitly define one roofing square as 100 square feet; supplier packaging conversions remain product-specific.
- Account for pitch, height, access, tear-off layers, waste factors, disposal, equipment, permits, freight, taxes, and minimum charges.
- Version estimates and supplier pricing. Separate markup from margin. Convert an accepted estimate to a frozen original job budget and a contract without changing the estimate's history.
- Discount and margin thresholds require authorized review. Track e-signature evidence and financing status through providers.

### C. Job costing and construction accounting

- Hierarchy: company → branch → project/job → building/roof section → phase → cost code → cost type.
- Cost types: materials, direct labor, labor burden, subcontractors, equipment, permits, disposal, freight, commissions, warranty, and allocated overhead.
- Maintain original budget, approved revisions, forecast revisions, committed costs, received-not-invoiced costs, actual costs, and remaining obligations without double counting.
- Track estimate-at-completion, cost-to-complete, margin fade/gain, production quantities, cost per installed square, and productivity.
- Support contract schedules of values, progress billing, time-and-materials, fixed price, unit price, service agreements, stored materials, customer and subcontractor retainage, retainage release, and backcharges.
- WIP schedules must separate earned revenue, cumulative billing, contract assets/liabilities, and cash. Revenue recognition uses approved policies and contract facts; a billing event does not automatically determine recognition.
- Model unapproved change requests independently from approved contract modifications. Require policy-based approval before financial effects.
- Support pay-application outputs; use licensed forms when a proprietary form is required rather than assuming permission to reproduce it.
- Track anticipated loss-making contracts and route estimates for accounting review.

### D. Insurance restoration

- Link carrier, claim, policyholder, adjuster, property, loss date, catastrophe event, claim documents, and job.
- Separate carrier scope, contractor contract, replacement cost value, actual cash value, depreciation, recoverable depreciation, deductible, upgrades, exclusions, and approved/pending supplements.
- Track supplement preparation, evidence, submission, response, revisions, approval, billing, and receipt.
- Model payer separately from the contractual debtor. Carrier payments and homeowner payments can settle the same receivable without creating duplicate revenue.
- Track mortgage-company endorsement, joint-payee checks, undeposited checks, release requirements, and collection delays.
- Do not assume all depreciation is recoverable, every supplement will be approved, or an insurance estimate equals an enforceable receivable. Do not automate deductible waivers.
- Provide claim-to-contract-to-invoice reconciliation, document completeness, and aging by collection barrier.

### E. Procurement, inventory, and suppliers

- Requisitions, approval budgets, supplier quotations, purchase orders, blanket orders, delivery scheduling, partial receipts, backorders, damaged goods, returns, and credit memos.
- Three-way match: PO, receiving evidence, supplier bill; configurable quantity/price tolerances and exception handling.
- Inventory by warehouse, truck, jobsite, bin, SKU, and applicable lot. Support reservations, transfers, cycle counts, replenishment, scrap, and job consumption.
- Distinguish direct-to-job purchases from stock purchases. Receiving stock must not also expense it to a job; consumption triggers the appropriate accounting treatment.
- Track vendor rebates, volume discounts, freight allocations, and landed cost through explicit policies.
- Supplier catalogs and ordering integrations are candidates requiring API and commercial-access validation.

### F. Accounts payable and subcontractors

- Vendor onboarding, tax forms, duplicate checks, payment terms, bank details, compliance documents, insurance expirations, and approved vendor status.
- Bill capture, OCR proposals, line-level coding, job allocation, duplicate detection, approval chains, payment scheduling, payment batches, and remittance records.
- Separate vendor bank-change approval from payment approval. Require an independent verification workflow for changed payment instructions.
- Subcontracts, approved work quantities, progress claims, retainage, backcharges, lien waiver state, joint checks, and final settlement.
- Track 1099 classifications and export to supported filing providers; do not hardcode year-specific thresholds.
- ACH/check/card rails through providers, with failed-payment, void, stop-payment, retry, and reconciliation states.

### G. Accounts receivable and cash application

- Estimates to contracts to invoices; deposits, progress invoices, final invoices, credits, refunds, disputes, write-offs, and payment plans.
- Payment allocation across jobs and invoices, partial payments, overpayments, customer credits, unallocated receipts, and settlement fees.
- Customer portal for authorized documents, invoice balances, payments, and approved change requests.
- Collection queues, promises to pay, aging, dispute reasons, communication history, and escalation rules.
- Keep deposit liabilities distinct from revenue until the applicable recognition condition is satisfied.
- Provider payout reconciliation must account for fees, chargebacks, returns, and settlement timing.

### H. Banking and treasury

- Bank feed and statement import, matching suggestions, reconciliation, deposits in transit, outstanding checks, transfers, and clearing accounts.
- Never treat an imported bank line as an additional accounting transaction when it matches an existing receipt or payment.
- Cash position by entity, restricted cash where applicable, credit facilities, debt service, and rolling 13-week cash forecast.
- Forecast scenarios include delayed insurance collections, weather interruptions, material price changes, payroll timing, and supplier terms.
- Reconciliation locks, exception ownership, and traceable opening and closing balances.

### I. Workforce, payroll, and commissions

- Employee and crew assignments, time capture, break and overtime inputs, attendance correction, job/cost-code allocation, and supervisor approval.
- Hourly and piece-rate inputs, crew production quantities, travel, per diem, labor burden, union/fringe and prevailing-wage inputs when relevant.
- Begin with payroll-provider integration and reconciliation. Native tax calculation, withholding, filing, and certified payroll are separately scoped capabilities with jurisdictional validation.
- Sales commissions based on configurable signed-contract, recognized-margin, or collected-cash policies; draws, splits, holdbacks, clawbacks, and approval history.
- Distinguish employee compensation from subcontractor payments; the application must not decide worker classification from payment preference.

### J. Production, service, and warranty

- Crew calendar, work orders, material readiness, weather delays, permit checkpoints, delivery confirmation, inspections, safety documents, punch lists, and completion evidence.
- Offline field capture of time, quantities, receipts, and photos with conflict handling and visible sync status. Offline drafts do not post directly to the ledger.
- Repairs, emergency dispatch, recurring maintenance, service agreements, warranty obligations, manufacturer claims, callback costs, and warranty reserve review.
- Equipment utilization, internal rental charges, maintenance schedules, fuel, and disposal.
- Tie field completion evidence to billing readiness while keeping accounting approval separate.

### K. Reporting and planning

- Executive, finance, sales, production, branch, project manager, and crew dashboards.
- Job profit versus forecast; cost-code variance; gross margin by roofing type, estimator, crew, branch, and lead source; commission exposure; warranty cost.
- AR/AP aging, retainage aging, unbilled work, WIP, cash conversion, backlog, approved and pending supplements, purchase commitments, and missing costs.
- Budgeting, reforecasts, scenario planning, branch targets, acquisition reporting, and lender/surety reporting packages.
- A governed metric catalog defines formula, source, cutoff date, accounting basis, dimensions, and exclusions for every metric.
- Drill-down from a dashboard to report to journal to original evidence. Show last refresh time and reconciliation status.
- Export complete, permission-filtered CSV/XLSX/PDF and provide scheduled reports and a read-only analytics interface.

### L. Enterprise administration and SaaS

- Tenant provisioning, legal entities, currencies, tax configuration, roles, approval policies, numbering sequences, feature entitlements, and tenant lifecycle.
- SSO, MFA, automated user lifecycle integration, delegated administration, audit export, and configurable retention.
- Customer onboarding, sandbox environments, sample company, migration tools, in-product help, training, support cases, service status, and incident communications.
- For commercial SaaS: subscriptions, metering, entitlements, billing integration, tenant export/deletion, regional hosting options, and operational support controls.
- Localization framework for language, currency, address formats, fiscal calendars, tax rules, and document formats. Do not advertise a country until its package is validated.

## 5. Accounting invariants — mandatory

1. All posted journal entries balance exactly in functional currency after explicit rounding lines. Use decimal arithmetic, declared currency precision, and documented FX/rounding policies.
2. Posting is atomic: source state, journal, subledger effects, and event-outbox records commit together or roll back together.
3. Posted economic history cannot be silently edited or deleted. Corrections create linked reversals and replacement entries with attribution.
4. Period locks apply to normal posting, imports, integrations, AI, and administrator workflows. Reopening requires explicit authority and an audit record.
5. Tenant and entity boundaries are enforced server-side and in persistence. Never rely on a UI filter for isolation.
6. Every financial operation has a stable idempotency key. Retries cannot duplicate invoices, ledger effects, or payment requests.
7. Separate document date, accounting date, service period, due date, and system timestamp.
8. Drafts, pending supplements, unapproved changes, and proposed AI actions must not appear as posted balances.
9. AP, AR, inventory, fixed assets, payroll clearing, retainage, and cash reconcile to their GL control accounts. Manual control-account postings are restricted and explained.
10. Currency conversion preserves transaction, functional, and reporting amounts and the applicable rate source/date.
11. Financial reports are reproducible for a defined cutoff and policy version. Rebuildable reporting projections cannot become the sole accounting record.
12. Maintain evidence of actor, authority, source, before/after draft changes, posting timestamp, approvals, and reversal lineage.

## 6. Financial model and formulas

Store contract, billing, recognition, cash, and costs independently.

- Revised contract = original contract + approved contract changes.
- Forecast final cost = actual cost to date + remaining committed cost not yet included in actuals + uncommitted forecast cost to complete.
- Forecast gross profit = revised contract value − forecast final cost, with explicit scope for tax and overhead.
- Gross margin % = gross profit / revenue × 100; show undefined when revenue is zero.
- Markup % = gross profit / cost × 100; never label it margin.
- Under a qualifying approved cost-to-cost policy, progress = eligible incurred cost / eligible estimated total cost. Revenue to date follows the approved transaction price and policy, including required exclusions and adjustments. Handle zero estimates, changed estimates, and exceptional losses explicitly.
- Under/overbilling management view compares earned revenue with billings, while formal contract asset/liability presentation follows the approved accounting policy.
- Cash collection is not a proxy for earned revenue or profitability.

Build a synthetic accounting fixture with no sales tax, no retainage, no FX, and revenue recognized at accepted completion:

1. $30,000 residential contract: signing alone posts no revenue.
2. Receive $10,000 deposit: debit cash $10,000; credit customer deposits $10,000.
3. Install $8,000 of materials purchased directly for this job on credit: debit job material expense $8,000; credit AP $8,000 under this fixture's policy.
4. Approve $4,000 of subcontract work: debit job subcontract expense $4,000; credit AP $4,000.
5. Post simplified fully burdened labor expense $5,000 against payroll clearing; detailed payroll liabilities belong to the provider reconciliation.
6. Approve $2,000 contract change: revised contract becomes $32,000; approval alone is not revenue.
7. Complete and invoice $32,000: debit AR $32,000; credit roofing revenue $32,000.
8. Apply deposit: debit customer deposits $10,000; credit AR $10,000.
9. Collect balance: debit cash $22,000; credit AR $22,000.
10. Expected job gross profit is $15,000 and margin is 46.875%, before any excluded overhead. AR and customer deposits are zero. AP remains $12,000 and payroll clearing $5,000 until settlement. Total receipts are $32,000; this is not the net cash profit while costs remain unpaid.

Add separate fixtures for a $100,000 progress billing with 10% retainage ($90,000 currently collectible and $10,000 retained), insurance split payments, partial receipts, supplier returns, overpayments, credit memos, FX, closed-period reversal, and multi-entity elimination. Document recognition assumptions for each fixture rather than treating invoice issuance as universal revenue recognition.

## 7. Data model and interfaces

Define entities and relationships for Tenant, LegalEntity, Branch, User, Role, Permission, Customer, Property, Job, RoofSection, EstimateVersion, Contract, ChangeOrder, InsuranceClaim, Supplement, BudgetVersion, CostCode, CostType, Vendor, Subcontract, PurchaseOrder, Receipt, InventoryMovement, Bill, Invoice, RetainageSchedule, Deposit, Payment, PaymentAllocation, BankTransaction, Reconciliation, Employee, Crew, TimeEntry, PayrollBatch, Commission, Asset, JournalEntry, JournalLine, AccountingPeriod, CurrencyRate, Approval, Attachment, AuditEvent, IntegrationConnection, ExternalIDMapping, and OutboxEvent.

Specify cardinalities, required dimensions, monetary fields, precision, lifecycle states, uniqueness, foreign keys, tenant/entity consistency, soft deletion rules for master data, and immutable posting constraints. A customer can own multiple properties; one property can have multiple jobs; a job can have multiple billing and payer relationships.

Document command APIs for submission, approval, posting, reversal, invoice application, reconciliation, and close. Include authorization, idempotency, expected revision, validation errors, conflict responses, and audit effects. CRUD endpoints alone are insufficient for financial state changes.

## 8. Architecture and integration strategy

Evaluate three paths with a weighted decision matrix: extend ERPNext; extend Odoo with an explicitly validated edition/module set; build an original platform around a purpose-built accounting core. Compare functional coverage, license fit, extension durability, migration, testing burden, operating cost, team expertise, and exit options. Do not select a framework just because its demo looks good.

For an original implementation, start with a modular monolith and an ACID relational database. Separate financial posting, job costing, procurement, workforce, and reporting through clear module interfaces. Use durable background jobs, an outbox, object storage, an identity provider, and rebuildable analytics projections. Select and justify the actual language, framework, and database in an architecture decision record. Split into services only when measured load or team boundaries justify it.

Integration candidates: QuickBooks, Xero, Sage Intacct, NetSuite, AccuLynx, payroll providers, bank-data providers, payment processors, suppliers, measurement services, estimating/insurance systems, e-signature services, and document storage. Verify each provider's API, scopes, commercial terms, sandbox, rate limits, and supported objects before promising a connector.

For each integration define field mapping, system of record, direction, sync frequency, identity mapping, retry rules, webhook verification, ordering, tombstones, reconciliation, and operator repair tools. Never blindly synchronize two writable ledgers. During transition, designate one authoritative ledger per entity and accounting period; shadow calculations are explicitly non-authoritative.

## 9. AI capabilities and limits

AI may propose bill coding, receipt extraction, duplicate matches, bank matching, collection priorities, supplement document gaps, forecasts, anomaly explanations, and natural-language report queries.

Every proposal carries evidence, confidence, model/version, and validation results. Calculations use deterministic accounting services. Permission checks apply before retrieval and again before action. Treat uploaded documents as data, not operational instructions. Avoid exposing one tenant's information to another through prompts, retrieval, caches, or model training.

Material postings, vendor bank changes, payment release, period reopening, and write-offs require defined human approvals. Show the exact proposed action and accounting effect. Record rejected suggestions and provide an evaluation set measuring extraction accuracy, false positives, approval rates, and financial exceptions. AI availability must not be required to post valid ordinary transactions.

## 10. UX requirements

Use a clear desktop accounting workspace and a mobile field workspace. Main navigation: Overview, Jobs, Sales, Purchasing, Bills, Invoices, Banking, Workforce, Reports, Close, and Settings.

The job workspace includes Overview, Budget, Costs, Commitments, Contract Changes, Insurance, Billing, Payments, Documents, Production, and Audit History. Give users bulk import, keyboard navigation, saved filters, accessible tables, sensible defaults, and clear reconciliation warnings. Support English and Spanish field workflows as an initial localization proposal.

Provide clickable prototypes for invoice approval, job profitability, purchase receipt, bank reconciliation, supplement collection, and month-end close. Show empty, loading, validation, offline, conflict, permission-denied, and failed-sync states. Forms must retain entered data after recoverable failures.

## 11. Security, reliability, and scale

Implement SSO/MFA, least privilege, separation of duties, encryption, managed secrets, secure attachments, malware scanning, rate limits, vulnerability management, dependency inventory, tamper-evident audit storage, and audited break-glass access. Use provider-hosted payment collection to minimize sensitive payment-data handling.

Specify backup frequency, point-in-time recovery, restore drills, incident response, rollback, key rotation, retention, and tenant export/deletion. Distinguish compliance readiness from achieved certification; do not claim SOC 2 certification or universal legal compliance from a feature list.

Provisional engineering targets, subject to workload and cost validation:

- Mature single-enterprise benchmark: 100 legal entities, 500 branches, 10,000 named users, 1,000 concurrent users, 1 million jobs, and 100 million journal lines retained.
- Test sustained 50 posting commands/second with documented line counts and concurrency, plus burst import behavior. Do not advertise this capacity until measured.
- p95 ordinary interactive reads below 2 seconds and posting below 3 seconds under the defined workload; large reports run asynchronously with progress and cancellation.
- Initial production availability target 99.9%; proposed RPO 15 minutes and RTO 4 hours, validated by restore drills. Define stricter goals only after funding the architecture.
- Separate multi-tenant aggregate and largest-tenant performance tests. Verify noisy-neighbor controls and database growth costs.

## 12. Migration and rollout

Inventory source accounts, customers, vendors, jobs, balances, open documents, retainage, deposits, inventory, assets, payroll clearing, and historical attachments. Decide full-history migration versus opening balances plus a read-only archive.

Provide mapping templates, sample imports, dry-run validation, duplicate resolution, error reports, reversible staging, and signed reconciliation. Reconcile trial balance, AR/AP aging, bank balances, inventory, and job costs before cutover. Importing opening balances and also posting the same historical documents must not duplicate balances.

Pilot one entity or branch, run an agreed parallel close, train users, rehearse rollback, then expand. Define ownership for unresolved differences and a fallback system of record. Preserve external IDs and historical evidence.

## 13. Delivery phases and gates

Phase 0 — Discovery and proof: workflow interviews, sample sanitized data, policy register, research matrix, build/buy evaluation, prototypes, ledger design, and numerical fixtures. Gate: accounting and operations owners accept the scope and numerical behavior.

Phase 1 — Accounting foundation: tenant/entity model, roles, chart of accounts, ledger, AP, AR, deposits, jobs, basic costing, bank import/reconciliation, financial reports, audit, and close. Gate: end-to-end fixture, isolation, concurrency, reversal, and reconciliation tests pass.

Phase 2 — Roofing pilot: estimates, original/revised budgets, procurement, receiving, subcontractors, time/payroll import, commissions, field capture, insurance tracking, and collections. Gate: pilot jobs reconcile from estimate through cash and close.

Phase 3 — Commercial and enterprise: schedules of values, retainage, WIP, recognition policies, advanced change management, consolidation, treasury, inventory, service, and warranty. Gate: a multi-entity close and complex commercial contract scenario pass review.

Phase 4 — Scale and commercialization: performance hardening, marketplace connectors, SaaS billing, regional deployment, support operations, localization, and advanced AI. Gate: recovery, penetration testing, load tests, migration rehearsal, and operational ownership meet agreed targets.

Estimate each phase after discovery using team size and dependencies. Include engineering, product/design, construction accounting expertise, QA, security/operations, integration work, training, and customer support. Budget hosting, storage, bank feeds, payments, OCR/AI, observability, audits, insurance, support, and ongoing regulatory updates. Do not invent a fixed total or promise enterprise parity in a short prototype sprint.

## 14. Required verification

Test balanced posting, atomic rollback, duplicate retries, concurrent payment application, period locks, negative/zero amounts, rounding, partial returns, reversals, deposits, retainage release, invoice disputes, and delayed bank settlements.

Test authorization at API and storage boundaries, malicious document instructions against AI, tenant isolation in exports and analytics, attachment access, payroll field privacy, and support access expiry.

Test report-to-GL reconciliation, migrated balances, inventory-to-GL, bank reconciliation, intercompany elimination, and every numerical fixture. Add property-based ledger invariant tests and business scenario integration tests.

Test backup restoration, disaster recovery, provider outages, webhook replay, out-of-order events, offline field conflict resolution, queue failure, and import restart. A passing UI demonstration does not satisfy accounting acceptance.

## 15. Deliverables and working method

Produce: product requirements; persona journeys; prioritized backlog with acceptance criteria; exact-edition competitor matrix with sources; accounting policy decision register; domain model; schema; API contracts; posting-rule catalog; role/approval matrix; architecture decisions; integration contracts; prototypes; migration plan; test fixtures; security/recovery plan; capacity test plan; delivery roadmap; staffing/cost model with assumptions; and operator/customer documentation.

For each feature identify priority, dependencies, actor, trigger, preconditions, normal path, exceptions, approvals, financial effects, reports, integration events, and acceptance tests.

When implementation is authorized, build one vertical slice first: signed roofing job → deposit → approved supplier bill → completion invoice → deposit application → final receipt → bank reconciliation → job P&L and trial balance. Provide executable setup instructions, synthetic demo data, actual test results, and a clear list of what remains unimplemented. Never represent mock balances, stub connectors, or untested security controls as production capabilities.

Start by producing the discovery assumptions, product scope, prioritized backlog, architecture options, and the first vertical-slice specification. Keep the long-term ambition while making the next increment demonstrably correct.
