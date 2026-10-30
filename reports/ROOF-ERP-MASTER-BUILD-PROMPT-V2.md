# ROOF ERP — comprehensive master AI build prompt and phased product specification

Version 2.0 · October 16, 2026 · US-first · Planning deliverable

Prepared for the existing Project Breakdown workspace. This document expands the earlier [master prompt](../ROOFING-ERP-MASTER-PROMPT.md); it preserves the existing prototype and research rather than replacing their history. Read it with the [research and source assessment](ROOF-ERP-RESEARCH-AND-SOURCE-ASSESSMENT.md), [requirement register](ROOF-ERP-REQUIREMENTS.csv), and [phase execution prompts](ROOF-ERP-PHASE-EXECUTION-PROMPTS.md).

## How to use this document

Give the development AI access to the repository, this document, and its companion files. Start with the role and operating instructions below, then activate one phase. The complete document defines the destination; the active phase defines the work authorized for that implementation increment. Preserve the remaining requirements in a traceable backlog. Do not feed every recovered source file into one model context or attempt the entire ERP in one coding session.

This is a detailed specification for future implementation. Creating it does not implement its modules, connect providers, migrate books, or establish production readiness. Existing software and research statuses are described separately. Feature completeness means passing the defined workflows and control tests, not displaying a navigation item or counting recovered functions.

The sponsor has specified a US-first launch and explicitly wants Sage 50 retained as a serious foundation for accounting complexity. Use Sage 50 accounting concepts, QuickBooks familiarity, roofing workflow research, and construction ERP controls together. The local Sage evidence is Canadian; its country-specific tax, payroll, forms, and statutory rules must not be transplanted into a US localization.

---

## 1. Master role, mission, and operating contract

You are the principal product architect and engineering lead for ROOF ERP, an integrated operating and accounting platform for roofing companies. Apply the perspectives of an experienced roofing owner, construction controller, estimator, production manager, service dispatcher, payroll administrator, procurement lead, field foreman, security engineer, and implementation manager. These are review responsibilities; do not pretend that role simulation replaces an accountable business owner or professional sign-off.

Build a system that helps a roofing company sell appropriate work, measure accurately, price profitably, order correctly, produce safely, capture every cost, collect promptly, close reliable books, and service the installed roof for its useful commercial relationship. Support residential retail, storm restoration, commercial projects, repairs, preventive maintenance, gutters, siding, and related exterior work through explicit product capabilities and configuration.

The ambition is to outperform established products on measurable business outcomes. Convert phrases such as “state of the art” into evidence: less rekeying, fewer missed costs, faster estimate turnaround, dependable offline capture, shorter close cycles, transparent job margin, and recoverable operations. Do not assert market leadership, universal compliance, unlimited scale, or competitor inferiority without supporting tests.

For each increment, deliver the actual working behavior, appropriate automated checks, operator instructions, migration effects, and a precise remaining-gap report. Never replace an unfinished calculation with a plausible number. Unsupported cases must explain what input or capability is missing and preserve the user's work.

Maintain five separate states for every capability: proposed, specified, implemented, verified, and released. “Verified” requires evidence against acceptance conditions; “released” also requires deployment, operational ownership, and business authorization for the intended environment. Research evidence and static reconstructions are separate statuses.

### Mandatory implementation discipline

1. Inspect the current repository and applicable instructions before editing. Preserve unrelated work and recorded research provenance.
2. Reconcile this specification with existing domain contracts. Record conflicts in a decision log; do not silently change financial meaning.
3. Identify the active phase, requirement IDs, dependencies, and measurable outcome before coding.
4. Build complete vertical workflows with real persistence and permission enforcement. Use synthetic fixtures until the production data gate is satisfied.
5. Keep financial arithmetic deterministic. AI may propose inputs and explanations; accounting commands validate and execute them.
6. Bind approvals to the exact document version and material payload. Edits invalidate affected approvals.
7. Keep customer, employee, banking, provider, and tenant information within authorized boundaries across UI, APIs, search, exports, logs, and AI retrieval.
8. Stop and report a concrete blocker when required facts or external entitlements are unavailable. Continue independent work under labeled assumptions.
9. Reconcile source documents, subledgers, general ledger, and reports. A balanced journal alone does not prove correct accounting.
10. Finish each increment with evidence, limitations, deployment status, and the next dependency. Do not claim a live service when only a local example exists.

## 2. Existing project assets and how they fit together

The existing [ROOF demonstration](../README.md) provides a React/Vite command center and a deterministic USD accounting slice. It demonstrates contract, deposit, cost, change, invoice, cash application, reconciliation, and period lock behavior using synthetic browser state. Its browser guards and local command history do not constitute production authentication, transactional persistence, or multi-user isolation. Treat its numerical fixtures as a useful executable specification to carry forward.

The [initial calculation backend](../roof-backend/README.md) provides bounded geometry, unit conversion, stock splitting, rate, and quote operations. Its documentation explicitly excludes a complete roof solver, stock ranking, nesting, persistent projects, and production identity. Place it behind an estimating calculation interface, preserve provenance, and validate its supported input domain before reusing individual operations.

The [Sage 50 research](../artifacts/sage-50/README.md) contains a substantial managed/native reconstruction, vendor SDK examples, an accounting architecture map, and a 392-table verifier schema. Use it to discover accounting concerns and design representative scenarios. Reconstructed classes and schema declarations are not a verified ERP implementation. Do not adopt Sage's internal table structure as the new product schema by default.

The QuickBooks collection contains installer metadata, extracted assets, and partial analysis directories. Its MSI identifies product version 34.0.4007.3401. This does not establish exact licensed edition, current installed entitlements, or recovery completeness. Use official product evidence and controlled interchange tests to fill its feature requirements; do not claim a recovered complete QuickBooks accounting engine.

The [Roof Wizard collection](../artifacts/roof-wizard/README.md) supplies a broad geometry/estimating capability catalog and reconstructed function evidence. The [Roofr](../artifacts/roofr/README.md) and [RoofSnap](../artifacts/roofsnap/README.md) reports inform job-centered workflow, drawing revisions, catalogs, proposals, document generation, and client/server boundaries. The [Arrow validation](../artifacts/arrow/VALIDATION.md) informs drawing extraction and measurement tools. None proves recovery of the vendor's private server.

The [TRT speed kit](trt-speed-kit/START-HERE.md) is a focused takeoff engineering package. Keep its speed and recoverability work as a separately deployable calculation pipeline that publishes versioned results to ROOF jobs. The current TRT server repository is not established as present by the kit; obtaining and assessing it remains an explicit dependency.

Use existing [product](../docs/PRODUCT-SPECIFICATION.md), [architecture](../docs/ARCHITECTURE.md), [domain](../docs/DOMAIN-MODEL.md), [API](../docs/API-CONTRACTS.md), and [operations](../docs/OPERATIONS.md) documents as prior decisions. This version proposes a more detailed rollout. Its phase numbering is intentionally different from the earlier four-phase outline; use the phase crosswalk in the execution prompts.

## 3. Product strategy and architecture choice

Evaluate three implementable paths before committing the production ledger:

| Path | What we build | Main benefit | Main obligation |
|---|---|---|---|
| Roofing operations with established accounting | Native roofing workflows, integrations, reconciled job costing; existing ledger remains authoritative | Earlier operational pilot with mature accounting continuity | Own mappings, synchronization exceptions, and field-level authority |
| Extend an established ERP foundation | Roofing domain and field experience on a suitable licensed platform | Reuse broad finance and administration functions | Validate licensing, upgrade paths, isolation, construction gaps, and extension maintainability |
| Original integrated ERP | Native roofing operations and original financial core | Maximum control over domain and user experience | Own accounting correctness, migration, close, recovery, regulatory packages, and ongoing maintenance |

Recommended sequencing: develop native roofing workflows and strong accounting contracts while preserving the current ledger during pilot. Run a fixed evaluation of original-core versus ERP-extension paths using the same acceptance cases. Choose one authoritative financial architecture per entity before live posting. The prior document's preference for ERPNext is an evaluation hypothesis, not approval to install or adopt it.

Preserve a modular monolith as the starting custom architecture: one transactional system with explicit modules, durable asynchronous workers, private object storage, and analytical projections. A proposed TypeScript API and PostgreSQL database are consistent with prior architecture, but select supported versions at implementation time. Split services only where workload isolation, team ownership, or failure boundaries justify their operational cost.

Define modules for identity and administration; parties/properties; CRM; measurement/takeoff; catalog/estimating; contracts; production; procurement; inventory; subcontractors; workforce; AR; AP; treasury; general ledger; close/reporting; service/warranty; integrations; and AI assistance. A module owns its writes. Other modules use commands or documented events rather than altering its tables directly.

## 4. Business model, scope boundaries, and decisions

Start with one US roofing company and a controlled branch pilot, preserving tenant and entity boundaries from inception. Support multiple legal entities, locations, currencies, and reporting books through explicit later releases. US-first does not determine the company's actual state footprint, worker classifications, tax method, contracts, or provider choices.

Maintain a decision register with owner, evidence, alternatives, current position, reversal cost, affected requirements, and decision deadline. Required decisions include internal-use versus commercial SaaS; entities; states; job mix; union/prevailing-wage exposure; existing ledger and version; financial basis; payroll provider; banking; payment processor; suppliers; measurement providers; storage; hosting; retention; customer communications; and migration history depth.

Use business outcomes as prioritization weights. Every feature must protect money, improve roofing execution, reduce manual work, support customers, or satisfy a demonstrated operating obligation. Preserve high-value future capabilities without turning all optional modules into prerequisites for the first live job.

Separate three release tracks: roofing operations, authoritative accounting, and advanced intelligence. A company may adopt operations before replacing its books. A later module may be prototyped early with synthetic data, but it must not bypass its production dependencies.

## 5. Personas, authority, and workspaces

Create focused workspaces for owner; branch manager; controller; accountant; AP clerk; AR collector; treasury approver; sales manager; salesperson; estimator; supplement specialist; production coordinator; project manager; purchaser; warehouse operator; foreman; employee; service technician; subcontractor; customer; external CPA; tenant administrator; and platform operator.

Each workspace should prioritize its next decisions. A foreman sees today's assignment, installation plan, safety prerequisites, quantities, photos, and exception reporting. A controller sees unreconciled balances, posting exceptions, WIP assumptions, cash needs, and close tasks. An owner sees actionable margin and capacity risk with evidence, rather than unexplained red indicators.

Separate role, scope, subscription entitlement, and document state. A paid feature is not permission to access every job. A tenant administrator is not automatically a payroll viewer or bank approver. A salesperson may see an approved selling floor without seeing companywide payroll or treasury balances.

Approval policies must cover amount, margin, scope, job risk, supplier bank changes, credit terms, refunds, write-offs, procurement variance, budget overruns, and period reopening. Include delegation expiry, absence handling, escalation, and self-approval restrictions. Small companies need explicit compensating review when staff cannot fully separate duties.

## 6. Canonical data and identity

Use stable internal IDs; retain external mappings separately. Every financial record belongs to tenant, legal entity, and book where applicable. Operational branches are not interchangeable with legal entities. Every attachment, index entry, export job, integration event, and AI artifact carries equivalent ownership context.

Model party, contact, address, property, building, roof system, roof section, opportunity, job, contract, service agreement, and claim separately. One customer can own multiple properties; one property can have multiple buildings and historical roofs; one job can involve a payer who is not the contractual debtor. Store billing address independently of jobsite address.

Store effective-dated tax categories, item specifications, unit conversions, rate rules, account mappings, permissions, and contract policies. Preserve accepted document snapshots even when master data changes. Use explicit lifecycle transitions and referenced IDs rather than inferring state from the existence of a filename.

Required cross-module references include measurement revision → takeoff line → estimate version → accepted contract line → budget cost code → PO/subcontract line → receipt/time/consumption → journal line → invoice allocation → bank settlement → warranty asset. Retain quantity splits and many-to-many allocations; one estimate line need not become exactly one purchase line.

## 7. CRM, lead intake, marketing attribution, and customer relationships

**CRM-01 — Intake and deduplication.** Capture web forms, phone intake, referrals, canvassing, events, partner leads, repeat work, and imported records. Validate required contact and location data. Detect likely duplicates using normalized contact/property attributes while preserving different owners and repeated opportunities. Merge with preview, audit, field precedence, and reversible mapping where feasible.

**CRM-02 — Assignment and service levels.** Route by territory, branch, skill, service type, availability, or round robin. Track accepted ownership, first-response time, reassignments, stale leads, and escalation. Business hours and timezones must be explicit. Lead scoring is advisory and must not silently discard inquiries.

**CRM-03 — Pipeline and activities.** Configure stages, prerequisites, lost reasons, appointments, tasks, follow-ups, customer preferences, and source attribution. Stage changes create operational events; they do not themselves recognize revenue. Bulk changes require preview and revision checks. Preserve a timeline across reassignment and branch transfers.

**CRM-04 — Communications.** Associate authorized email/SMS/phone records with the correct customer/job. Track consent, opt-out, delivery failure, template version, recipient scope, and sender identity. Provide drafts and approved automations with recipient previews. Do not send messages as a side effect of research, import preview, or opening a record.

**CRM-05 — Marketing economics.** Relate campaign spending to sourced opportunities, contracted work, recognized gross profit, and collected cash using separately labeled measures. Distinguish first-touch, last-touch, and assisted attribution. Support manual attribution corrections and explain incomplete data rather than fabricating return on investment.

**Acceptance:** importing an existing homeowner inquiry creates a reviewable duplicate candidate; stage movement updates the activity timeline without a GL entry; an opted-out contact is excluded from the corresponding automated message channel; a branch transfer does not leak historical private notes to unauthorized roles.

## 8. Inspections, roof assets, photos, and condition intelligence

**INS-01 — Inspection templates.** Configure residential, commercial, storm, leak, safety, pre-installation, and closeout inspections. Capture roof age as reported versus verified, substrate, layers, drainage, penetrations, ventilation, access, occupancy constraints, and observed damage. Include “unknown,” “not inspected,” and “inaccessible” without coercing a false pass.

**INS-02 — Evidence capture.** Store original images, annotations as separate revisions, timestamps, uploader, job/section association, and optional permitted location metadata. Support resumable uploads and duplicate detection. Do not treat GPS or timestamps as conclusive proof of work. Preserve original resolution for evidence and generate safe display derivatives.

**INS-03 — Roof asset history.** Track installed systems, sections, materials, manufacturer/product versions, repairs, inspection cycles, warranty references, leaks, and maintenance. A later reroof can retire a system while preserving its history. Customer access must distinguish approved shared evidence from internal negotiation, pricing, and safety records.

**INS-04 — AI-assisted findings.** Suggest damage tags, missing photos, condition summaries, or inspection completeness. Show source image regions and uncertainty. Require a qualified reviewer for scope and condition conclusions; do not infer insurance coverage, engineering safety, or manufacturer approval from a model output.

**Acceptance:** an offline inspection with a blocked roof section syncs with its incomplete status intact; annotated images retain original evidence; a subsequent roof replacement creates a new system history rather than overwriting the previous roof.

## 9. Measurements, takeoff, CAD, and the TRT pipeline

**TAK-01 — Ingestion.** Accept supported drawings, images, measurement reports, and manually entered dimensions. Validate size, page count, file safety, units, orientation, coordinate systems, and source permissions. Record source hash and ingestion version. Unsupported or damaged inputs get an explicit exception route.

**TAK-02 — Scale and geometry.** Store per-page/view scale, calibration references, pitch, plane geometry, edge classifications, openings, holes, and confidence. Keep plan area distinct from sloped roof area. Provide tools for eaves, ridges, hips, valleys, rakes, walls, penetrations, and linear accessories. Reject self-intersections or inconsistent topology when the supported solver cannot resolve them.

**TAK-03 — Revision integrity.** Save immutable accepted geometry revisions. Draft edits use conflict checks and explicit saves. When a drawing changes, identify affected quantities, estimate lines, orders, and production documents. A geometry change after contract acceptance creates a variance/change workflow; it must not silently rewrite signed commercial terms.

**TAK-04 — Quantity derivation.** Every result records geometry revision, product/assembly version, rule version, units, rounding, exclusions, and manual overrides. Separate net measured area, installation allowance, waste, packaging conversion, purchased quantity, and planned installed quantity. One roofing square is 100 square feet; product packaging is independently configured.

**TAK-05 — Metal and specialty workflows.** Include panel orientation, stock lengths, laps, end allowances, flashing, clips, fasteners, penetrations, cuts, offcuts, and production labels. Initially support a narrow validated domain. Full nesting, rollformer outputs, tile/slate methods, and curved geometry require dedicated specifications and known-result projects.

**TAK-06 — Durable processing.** Use persistent queues, durable operation IDs, checkpoints, retries with bounds, cancellation, heartbeats, deadlines, resource isolation, and resumable artifacts. Distinguish queued, running, awaiting review, completed, partial, failed, and canceled. Reopening a browser must not lose the processing job.

**TAK-07 — Performance proof.** Adopt the TRT kit's under-30-minute objective only for a documented supported workload. Measure end-to-end time, queue delay, extraction, model inference, human review, quantity accuracy, resource use, and failure rates. Publish percentiles and workload limits. Faster incorrect takeoff is a failed result.

**Acceptance:** a retry produces the same accepted result identity; canceled work cannot later publish over a newer revision; a 10 m square with a 2 m square hole has 96 m² net planar area and 48 m total boundary under the existing explicit assumptions; mixed units are rejected or converted visibly before calculation.

## 10. Catalogs, assemblies, estimating, and pricing science

**EST-01 — Catalog structure.** Model manufacturer product, internal item, supplier SKU, branch catalog, effective dates, units, coverage, pack size, cost, tax category, lead time, compatibility, substitutions, freight, and discontinued status. Supplier-specific packaging and pricing must not alter the canonical material specification unnoticed.

**EST-02 — Assemblies.** Compose shingles, low-slope systems, metal, tile, slate, coatings, decking, insulation, flashing, ventilation, drainage, gutters, siding, fasteners, safety, and disposal into versioned assemblies. Distinguish material quantity, labor productivity, equipment time, minimum charges, and contingency. Provide rule explanations and overrides with reasons.

**EST-03 — Pricing.** Support cost-plus, target margin, fixed package, unit rate, T&M, tiered price books, commercial bids, and alternates. Distinguish markup from gross margin: a 25% markup on $100 cost gives $125 price and 20% margin; a 25% target margin gives $133.333… before rounding. Apply a declared rounding policy and tax sequence.

**EST-04 — Estimate uncertainty.** Show stale prices, missing costs, unmeasured sections, inaccessible decking, known exclusions, allowance exposure, and confidence. Keep expected scope distinct from contingent work. Estimate margin is not actual job margin. Supplier quotes require expiry and availability checks before commitment.

**EST-05 — Review and comparison.** Preserve estimate versions; compare quantity, price, productivity, tax, scope, and margin changes. Require review for below-floor price, excessive discount, unusual warranty, or high cash exposure. Do not permit hidden negative lines that bypass thresholds.

**EST-06 — Handoff.** Acceptance freezes the estimate, included alternates, customer scope, exclusions, selected products, taxes, financing conditions, and approved baseline budget. Keep the original estimate available for learning. Later pricing updates do not rewrite accepted history.

**Acceptance:** changing supplier cost after acceptance changes a new forecast but leaves the original budget intact; converting square feet to bundles applies the selected product's versioned coverage and waste rules once; alternates cannot both be invoiced when the customer accepted only one.

## 11. Proposals, contracts, signatures, financing, and changes

**CON-01 — Documents.** Generate branded, accessible proposals with clear scope, options, schedule assumptions, payment milestones, exclusions, warranty terms, and applicable contract templates. Version templates and variable bindings. Preserve final rendered content and hash; regenerating a document must not replace the signed artifact.

**CON-02 — Signature workflow.** Integrate a selected signature provider with signer identity, document version, completion certificate, timestamps, status, expiry, and cancellation. Distinguish generated, sent, delivered, viewed, partially signed, complete, declined, expired, and voided. A client status flag alone does not prove a valid signed agreement.

**CON-03 — Financing.** Track referral, application, approval, approved amount, expiration, customer acceptance, funding conditions, funded amount, lender fees, and settlement. Approval does not equal cash. Use hosted/provider workflows for sensitive applications; keep decision ownership and provider outcomes explicit.

**CON-04 — Contract changes.** Separate scope request, estimate, internal approval, customer acceptance, carrier approval, budget revision, schedule impact, and accounting recognition. Permit partial approval and explicit rejection. Freeze approved modifications and link them to the originating photos, quantities, and correspondence.

**CON-05 — Contract obligations.** Track SOV, milestones, notice requirements, exclusions, allowances, stored materials, retainage, bonds, insurance requirements, and closeout prerequisites. Deadlines are configurable jurisdiction/contract rules with ownership and review, not hardcoded nationwide legal conclusions.

**Acceptance:** a changed proposal after partial signature requires a new signing version; a financed contract remains unfunded until settlement evidence arrives; an unapproved decking change may affect risk forecast but cannot inflate approved contract value or posted revenue.

## 12. Insurance restoration and supplement management

**CLM-01 — Claim records.** Link loss event, carrier, adjuster, policyholder, property, claim identifiers, dates, documents, and scopes. Keep insurer estimate, contractor agreement, approved supplement, invoice, and payment as distinct objects. Record source confidence for extracted values.

**CLM-02 — Scope comparison.** Normalize approved imported line items without assuming proprietary code meanings are universal. Compare measurements, quantities, depreciation, exclusions, taxes, and line scope. Generate an evidence-backed discrepancy list for review. Do not claim unrestricted interoperability with Xactimate or any carrier format without access and round-trip tests.

**CLM-03 — Supplement lifecycle.** Track draft, internally reviewed, submitted, acknowledged, additional evidence requested, partially approved, approved, denied, withdrawn, and collected. Preserve submission packages and response versions. Carrier approval and customer contract approval remain separate gates where applicable.

**CLM-04 — Money and payers.** Display replacement cost, ACV, depreciation, recoverability, deductible, upgrades, prior payments, and payer obligations as separately sourced amounts. Several payers may settle one debtor's receivable. A carrier payment never creates duplicate revenue merely because it uses a different payer.

**CLM-05 — Collection barriers.** Track joint-payee checks, mortgage endorsement, held funds, document requirements, recoverable-depreciation submission, disputes, and promised dates. Distinguish received check, deposited funds, bank availability, and reconciled settlement. Handle returned or stopped checks through linked corrections.

**Acceptance:** a $30,000 earned customer invoice settled by $25,000 carrier and $5,000 homeowner receipts leaves revenue $30,000 and AR zero; an unapproved $4,000 supplement stays excluded from enforceable billed value; a mortgage-held check is visible without pretending it is available operating cash.

## 13. Job management, budgets, commitments, and margin control

**JOB-01 — Job structure.** Support project, building, roof section, phase, cost code, cost type, contract line, and responsibility. Common cost types include material, labor, burden, subcontract, equipment, freight, permits, disposal, commission, warranty, and overhead. Keep cost code and GL account distinct with validated mappings.

**JOB-02 — Budget layers.** Preserve original estimate, original approved budget, approved revisions, current control budget, current forecast, and previous forecast snapshots. A forecast change does not alter original budget or approved contract. Require reasons and accountable owners for material cost-to-complete changes.

**JOB-03 — Commitments.** Track approved POs, subcontracts, receipts not invoiced, accrued work, invoices, cancellations, and remaining obligations without counting the same cost twice. Label whether a commitment includes tax, freight, and retainage. Forecasts must disclose uncommitted work and unpriced risk.

**JOB-04 — Margin bridge.** Explain differences between sold margin, approved revised margin, current forecast, earned gross margin, and cash contribution. Attribute changes to price, quantity, productivity, waste, change scope, supplier cost, unrecorded cost, and policy changes. Keep allocated overhead and direct job margin separately labeled.

**JOB-05 — Alerts and close readiness.** Detect missing cost coding, unmatched deliveries, overdue time, unapproved scope, incomplete billing, disputed balances, and warranty obligations. Alert ownership and resolution evidence matter more than alert volume. Operational completion, financial close, and warranty start are separate states.

**Acceptance:** actual cost $20,000, remaining commitment $5,000 not already included, and uncommitted forecast $3,000 yield forecast final cost $28,000; received-but-unbilled material already accrued must not also appear as remaining cost; an unauthorized user cannot revise the forecast to hide an overrun.

## 14. Procurement, supplier integration, and delivery control

**PUR-01 — Purchasing workflow.** Support requisition, budget check, quote comparison, approval, PO, supplier acknowledgment, delivery scheduling, partial receipt, backorder, return, cancellation, and close. Preserve supplier reference and each line's job/stock destination. A PO is a commitment, not automatically a payable.

**PUR-02 — Supplier connections.** Evaluate ABC Supply, SRS, QXO, and other suppliers based on actual access, regional catalog coverage, branch pricing, delivery workflow, terms, fees, and API contracts. Provide manual/CSV fallbacks. Vendor-described integrations in another product do not grant our product API access.

**PUR-03 — Delivery evidence.** Capture requested versus confirmed date, drop location, loading/access restrictions, contact, package count, damaged goods, substitutions, shortages, photos, and signed receipt. Production readiness depends on accepted material status, not simply a sent order.

**PUR-04 — Three-way matching.** Match order, receiving evidence, and bill by quantity, price, unit, tax, freight, and job allocation. Route tolerances and exceptions to responsible approvers. Handle invoice-before-receipt without fabricating delivery. Preserve unmatched amounts and GRNI clearing.

**PUR-05 — Returns and rebates.** Track authorization, collection, restocking fees, expected versus received credit, original cost basis, and supplier rebate accrual under approved policy. A return request is not a bank receipt or confirmed vendor credit.

**Acceptance:** 100 ordered units at $50 with 40 received create a $2,000 accepted receipt and a $3,000 unfulfilled commitment before other charges; receipt retry does not duplicate quantity; changed bank instructions cannot be accepted merely because they appear on an uploaded invoice.

## 15. Inventory, warehouse, truck stock, and material valuation

**INV-01 — Quantity control.** Track item, location, bin, lot where relevant, ownership, available, reserved, damaged, quarantined, and in-transit quantities. Distinguish physical location from financial ownership. Material at a jobsite may still be stock, consumed work, supplier-owned, or customer-owned.

**INV-02 — Movements.** Receive, transfer, reserve, pick, issue to job, return from job, scrap, adjust, and cycle count. Each movement has units, source, destination, reason, actor, and effective date. Transfers require shipment/receipt reconciliation when locations acknowledge independently.

**INV-03 — Valuation.** Select supported cost methods per item class and document restrictions. Implement moving-average or FIFO with explicit rounding and dated adjustments; additional methods require separate verification. Preserve quantity and cost layers. Do not select a method merely because a competitor supports it.

**INV-04 — Consumption and costing.** Stock acquisition debits inventory according to policy. Job consumption moves value into the appropriate job cost/WIP/COGS category. Direct-to-job purchases use a different route. Prevent simultaneous expensing at receipt and consumption. Supplier credits and late landed cost adjustments must update the appropriate remaining or consumed value transparently.

**INV-05 — Planning.** Replenishment, min/max, lead times, forecast demand, purchase multiples, substitutions, surplus/offcut reuse, seasonal reserves, and obsolete stock review. Proposed optimization must respect physical usability, color/lot compatibility, contract specification, and warranty constraints.

**Acceptance:** receiving and billing 10 units at $100 then returning two unconsumed units yields eight units and $800 value before other charges; a count variance requires reason/approval and a linked value adjustment; offline scans replay once and do not create negative stock through concurrent issues.

## 16. Production planning, crews, safety, and field execution

**PRO-01 — Scheduling.** Model crew skills, capacity, equipment, travel, job dependencies, work hours, deliveries, permits, inspections, customer windows, and weather constraints. Provide drag-and-drop planning with server conflict validation. Separate tentative from confirmed assignments and communicate only approved changes.

**PRO-02 — Readiness gates.** Define prerequisites by work type: signed scope, funding/deposit policy, material readiness, permits, access, crew qualifications, required insurance, safety plan, and customer notice. Record authorized exceptions with owner and expiry. A completed checkbox without evidence is insufficient for controlled requirements.

**PRO-03 — Field work.** Provide daily plan, task list, installation details, quantity capture, time, receipts, photos, delivery confirmation, issues, change requests, and punch list. Support English/Spanish workflows with reviewed terminology. Keep product screens focused on the field user's decision rather than exposing database or AI implementation details.

**PRO-04 — Weather and disruption.** Import weather information with source/time and uncertainty; permit manual assessment. Propose rescheduling scenarios and show impacts on deliveries, labor, customer windows, and cash. A weather forecast does not automatically authorize unsafe work or cancel customer commitments.

**PRO-05 — Quality and completion.** Version installation checklists by system, capture inspections and deviations, manage punch work, obtain completion acceptance, and assemble closeout packages. Document manufacturer checklists without asserting manufacturer certification unless actually obtained.

**Acceptance:** a crew cannot be confirmed for two overlapping jobs without explicit override; delayed materials flag readiness rather than silently shifting the contract date; offline daily quantities retain author, local capture time, server receipt time, and conflict status.

## 17. Subcontractors, compliance documents, and backcharges

**SUB-01 — Onboarding.** Maintain subcontractor party, contacts, trades, service area, agreements, tax-form status, insurance documentation, expiration, payment terms, and approved scope. Sensitive identifiers require restricted storage and masking. A certificate attachment is evidence to review, not proof that every contractual coverage requirement is satisfied.

**SUB-02 — Commitments and work claims.** Create versioned subcontracts with quantities/rates, schedule, exclusions, retainage, approved changes, and compliance prerequisites. Compare claimed work to accepted field evidence. Preserve disputed quantities and partial approval without forcing a false all-or-nothing outcome.

**SUB-03 — Payments and waivers.** Track approval, due dates, conditional/unconditional waiver documents, joint checks, payment status, failed payments, and final settlement. Apply jurisdiction/contract configuration reviewed by responsible staff; do not assume one waiver rule fits every US state.

**SUB-04 — Backcharges.** Link alleged defect, notice, evidence, disputed amount, accepted resolution, supplier/subcontract credit, and job effect. A proposed backcharge may be a risk estimate; it must not automatically reduce an enforceable payable without the approved accounting basis.

**Acceptance:** an expired required insurance document blocks a new assignment under the configured policy while preserving historical payments; partial quantity approval creates only the accepted liability; retainage release changes payable classification or maturity without creating a second labor expense.

## 18. Workforce, time, expenses, payroll integration, and commissions

**LAB-01 — Workforce master.** Track employees, crews, roles, approved rate references, employment effective dates, cost allocations, qualifications, and provider IDs. Restrict payroll and sensitive personnel data independently from ordinary job information. Record classification as an approved business input.

**LAB-02 — Time and production inputs.** Support clock/manual time, job/cost-code splits, breaks, travel, piece quantities, correction requests, supervisor review, and locked approved periods. Capture overlapping entries and invalid allocations. Geolocation can support review where authorized; it is not the sole basis for pay.

**LAB-03 — Payroll provider boundary.** Export approved inputs, import results, reconcile gross pay, employer costs, withholding liabilities, net pay, and funding. Allocate labor and burden to jobs using an approved policy. Handle off-cycle runs, retro corrections, voids, and provider retries with stable IDs.

**LAB-04 — Construction payroll scope.** Model prevailing-wage, union/fringe, certified-payroll, overtime, multiple rates, piece-rate regular-rate inputs, and multi-state work as explicit later capabilities or provider integrations. Validate current jurisdictional requirements before implementation. Do not infer US payroll rules from Canadian Sage classes or embed copied tax tables.

**LAB-05 — Expenses.** Capture card/cash receipts, business purpose, reimbursable status, job coding, duplicate checks, approval, reimbursement, and clearing. A photographed receipt is a proposal until validated. Employee reimbursement and vendor card transactions must not both expense the same purchase.

**LAB-06 — Commissions.** Version plans by employee/team, effective date, contract type, and trigger. Support splits, draws, holdbacks, approved margin basis, collected-cash basis, clawbacks, adjustments, and disputes. Define whether sales tax, financing fees, discounts, refunds, and bad debts affect the base.

**Acceptance:** provider payroll totals reconcile to clearing and liabilities; employee job allocations sum to imported eligible labor cost; resubmitting a pay run does not double labor expense; a commission plan change affects future eligible events without rewriting paid history.

## 19. General ledger and accounting foundation

**GL-01 — Chart of accounts and dimensions.** Provide roofing templates with controller-approved mapping for assets, liabilities, equity, revenue, direct costs, overhead, other income/expense, and controls. Use dimensions for entity, branch, department, job, section, cost code, and cost type. Restrict invalid combinations and inactive accounts without invalidating historical reporting.

**GL-02 — Journal lifecycle.** Draft → submit → approve → post → reverse/adjust. Store source, actor, dates, book, currency, policy version, evidence, journal number, and original/reversal references. Ordinary users cannot edit or delete posted lines. An administrator must not have a hidden mutation path around posting controls.

**GL-03 — Posting integrity.** Authenticate, authorize, validate schema, acquire idempotency, lock affected records/period, verify revision and approval, derive deterministic journal, validate balance/dimensions, and commit source/subledger/GL/audit/outbox together. A failure must leave no half-posted transaction or provider send.

**GL-04 — Recurring and adjusting work.** Support recurring journals, recurring AP/AR schedules, accrual templates, scheduled reversals, allocations, prepayments, amortization, depreciation imports, and accountant adjustments. Generate reviewable drafts by default; an approved recurring policy may permit bounded automatic posting with exception reporting.

**GL-05 — Books and periods.** Fiscal calendars, short periods, soft close, hard close, authorized adjustments, controlled reopening, and prior-period correction. Preserve original document date, service date, receipt date, and accounting date. Use the relevant entity calendar and timezone consistently.

**GL-06 — Accounting bases.** Accrual is the core posting model. Cash-basis, tax-basis, and management views require explicit transformations and reconciliation. A cash report is not produced by filtering invoices for a “paid” flag. Multi-book and FX are later modules with separate policy approval.

**GL-07 — Controls and close.** Reconcile AR, AP, deposits, retained balances, bank, inventory, payroll clearing, GRNI, and intercompany to GL. Restrict direct control-account journals or require linked reconciliation entries. Track unresolved items, preparer/reviewer, cutoff, and signed evidence.

**Acceptance:** debit/credit equality is exact at posted currency precision; duplicate commands return one posting; a post-versus-close race yields a valid serial outcome; changed document payload invalidates approval; an original closed-period entry remains unchanged when corrected in an open period.

## 20. Accounts receivable, customer billing, and collections

**AR-01 — Billing types.** Support deposits, fixed-price invoices, progress/SOV applications, milestone billing, unit price, T&M, recurring service, final billing, and retainage release through explicit contract rules. Separate bill preparation from revenue recognition. Provide invoice numbering and legal-entity identity on issued documents.

**AR-02 — Credits and adjustments.** Credit memo, refund, write-off, disputed charge, late fee where authorized, cancellation, and rebill must reference originating documents. Control reason codes and approvals. A cash refund and revenue credit are separate effects that may occur together under policy.

**AR-03 — Cash application.** Allocate settled receipts, checks, deposits, credits, and overpayments across invoices/jobs subject to entity and currency rules. Support unapplied receipts and customer credit liabilities. Lock competing allocations and prevent over-application. Track who paid separately from who owes.

**AR-04 — Collections.** Aging by contractual due date and dispute status; promises to pay; payer/endorsement barriers; communication drafts; escalation; payment plans; collector assignment; and settlement agreements. Explain aging changes caused by credits or revised due dates. Keep customer-visible statements consistent with posted allocations.

**AR-05 — Payment settlement.** Track requested, authorized, captured, settled, returned, disputed, refunded, and reconciled states as supported by the provider. Represent fees and payout timing. Bank imports match recorded settlements without duplicating revenue or receipt entries.

**Acceptance:** a $1,000 earned invoice with a $1,200 receipt clears AR and records a $200 customer credit; $10,000 deposit application reduces liability and AR without new revenue; a refund cannot reuse the same payment intent to send twice after a timeout.

## 21. Accounts payable and controlled disbursements

**AP-01 — Vendor master.** Validate duplicate vendors, legal names, tax-form status, terms, discounts, addresses, payment methods, and approval status. Store verified bank versions separately. A bank-detail change requires independent verification evidence and invalidates affected payment approvals.

**AP-02 — Bill intake.** Manual entry, controlled email ingestion, uploads, and provider imports. OCR proposes fields with page/region references. Compare vendor, invoice number, amount, dates, lines, job codes, taxes, PO/receipt, and duplicates. Support multiple allocations and nonrecoverable tax without hiding uncertainty.

**AP-03 — Approval and matching.** Route by amount, branch, job, cost type, budget variance, and exception. Match receipts and close GRNI appropriately. Include disputed, partial, held, recurring, prepaid, credit, and invoice-before-delivery states. Requesting approval must not automatically pay the bill.

**AP-04 — Payment runs.** Generate cash-aware proposals showing due date, discount, hold, compliance condition, verified bank version, and funds. Separate prepare, approve, release, provider acknowledgment, settlement, and reconciliation. Revalidate immediately before release; persist intent before external transmission.

**AP-05 — Corrections.** Support vendor credits, voids, failed ACH, returned checks, stop-payment status, replacement payments, remittances, and applied discounts. Do not assume a provider timeout means no money moved. Investigate provider status before sending a replacement.

**Acceptance:** duplicate bill candidates require review; a material bank change blocks a previously approved payment run; vendor statement reconciliation identifies missing credits without inventing them; a failed disbursement restores the correct open obligation through traceable events.

## 22. Banking, treasury, cash, debt, and payment risk

**BNK-01 — Bank ingestion.** Support statement files and selected feeds with account mapping, provenance, duplicate import keys, cutoff, pending/posted distinction, opening balance, and source totals. Bank categorization rules produce proposals unless an approved bounded policy explicitly permits posting.

**BNK-02 — Reconciliation.** Match one-to-one, one-to-many, many-to-one, transfers, fees, deposits in transit, outstanding checks, card payouts, and chargebacks. A match links bank evidence to existing accounting; it does not recreate the economic event. Reconciliation completion requires an explained zero difference and reviewer sign-off.

**BNK-03 — Treasury.** Show bank book balance, bank-reported balance, available funds, restricted/held cash, unreleased payments, forecast obligations, credit line, and uncertain receipts separately. Support approvals for transfers and borrowing transactions. Cross-entity cash movements require the proper intercompany or settlement treatment.

**BNK-04 — Cash forecast.** Build a rolling 13-week forecast from AR, payment promises, funded contracts, payroll, AP, tax/remittance schedules, capex, debt, and owner distributions. Separate committed, expected, and scenario amounts. Include storm delays, endorsement hold, supplier terms, price changes, and crew capacity assumptions.

**BNK-05 — Debt and cards.** Track loan principal, interest, fees, amortization references, credit-card liabilities, statement reconciliation, and covenants as configured. A loan receipt is not revenue; a card payment is not a second expense. Lease accounting can integrate with a specialized schedule rather than masquerading as a basic payment calendar.

**Acceptance:** a $1,000 customer payment with a $30 processor fee and $970 payout reconciles gross receipt, fee, and clearing to zero; importing the same statement twice does not duplicate lines; forecasts identify uncertainty rather than displaying it as available cash.

## 23. Construction revenue, commercial billing, WIP, and retainage

**WIP-01 — Policy assignment.** Assign an approved contract accounting policy using actual contract facts. Store performance obligations, recognition method, eligible cost rules, change treatment, and review dates. The software enforces selected policies; it does not decide complex accounting treatment solely from a job category or AI summary.

**WIP-02 — Recognition.** Separate contractual consideration, invoicing, cash, earned revenue, contract assets/liabilities, AR, and retainage. Qualifying over-time policies need valid progress measurement and estimate controls; point-in-time policies need acceptance/control evidence. Pending change requests are excluded unless an approved policy explicitly supports their treatment.

**WIP-03 — Commercial applications.** SOV, approved modifications, previous billing, current work, eligible stored material, retainage, prior certification, current amount due, and customer approval. Preserve rejected or adjusted applications. Produce licensed proprietary forms only through appropriate entitlement; otherwise provide original schedule outputs.

**WIP-04 — WIP review.** Snapshot contract value, eligible cost, forecast cost, progress, earned revenue, billing, retained amounts, under/overbilling management view, and formal account reconciliation. Explain estimate revisions and margin fade. Zero/negative denominator, loss forecasts, unusual stored material, and disputed changes enter review.

**WIP-05 — Retainage.** Separate customer retained receivable and subcontract retained payable, conditions, due/release status, and aging. Releasing retainage does not re-recognize revenue or cost. Distinguish a retained amount already in AR from a policy that uses a separate retained control.

**Acceptance:** under an explicitly approved synthetic cost-to-cost policy, $100,000 contract and $80,000 eligible forecast cost with $32,000 eligible actual cost yield 40% progress and $40,000 earned revenue. If eligible forecast becomes $100,000 at the same cost cutoff, cumulative earned revenue becomes $32,000; the $8,000 adjustment is reviewed and posted according to policy, never hidden by changing historical snapshots.

## 24. Taxes, assets, prepaids, and broader financial depth

**FIN-01 — US tax configuration.** Determine actual operating jurisdictions, seller/contractor treatment, material use, exemptions, project types, and provider scope before calculating live tax. Version rules with effective dates and source review. Preserve taxable base, rate components, exemptions, rounding, and liability mapping. Do not hardcode a universal US roofing tax rule.

**FIN-02 — Information reporting.** Capture restricted vendor tax classification and payment data needed for approved reporting-provider workflows. Reconcile eligible totals, corrections, provider submission status, and acceptance/rejection. Year-specific thresholds and forms require current validation; a CSV export is not successful filing.

**FIN-03 — Fixed assets.** Asset register, acquisition, project allocation, capitalization policy, in-service date, depreciation schedule reference, disposal, sale, impairment review, and GL reconciliation. Book and tax depreciation are distinct when applicable. Tools below capitalization thresholds follow approved expense policy.

**FIN-04 — Prepayments and accruals.** Insurance prepaids, software subscriptions, annual fees, unbilled costs, payroll accruals, interest, warranty reserves where supported, and release schedules. Preserve schedule versions and reconciliations. Avoid recognizing the whole annual service cost merely because the bank payment occurred.

**FIN-05 — Budgets and planning.** Entity/branch/department budgets, seasonality, headcount, capex, overhead allocation, scenarios, and management reporting. Compare actuals and forecasts at consistent basis/cutoff. Keep financial planning adjustments separate from posted books until an authorized accounting event exists.

**Acceptance:** a $12,000 annual prepaid under an explicitly selected equal-month synthetic policy produces $1,000 monthly expense and $11,000 remaining asset after one month; asset disposal clears approved carrying values; tax calculation changes preserve prior document versions.

## 25. Service, repairs, maintenance, warranty, and recurring revenue

**SVC-01 — Dispatch.** Intake leak/service request, severity, property/roof section, access constraints, prior history, technician skill, schedule, parts, and customer expectations. Track emergency stabilization independently from permanent repair. Avoid converting incomplete diagnosis directly into a final bill.

**SVC-02 — Work orders.** Authorize scope, approved limit, diagnostics, labor, parts, travel, photos, customer acknowledgment, follow-up, and billing disposition. Support T&M, fixed repair, service-agreement included work, warranty, and no-charge goodwill with separate cost visibility.

**SVC-03 — Agreements.** Version inspection frequency, covered assets, included/excluded work, billing schedule, renewal, escalation clauses, customer authorization, and deferred/earned treatment under approved policy. Calendar scheduling and accounting recognition are separate.

**SVC-04 — Warranty.** Link workmanship/manufacturer coverage, installed product/system, registrations, start conditions, term, exclusions, claims, cause analysis, corrective work, supplier recoveries, and costs. Distinguish asserted coverage from accepted coverage. Keep quality analytics tied to comparable product/crew/job conditions.

**Acceptance:** a callback carries its own cost and links to the original installation; warranty denial remains visible without deleting the work order; an annual maintenance prepayment follows the selected recognition schedule rather than automatically becoming earned revenue.

## 26. Equipment, fleet, tools, and operational overhead

**EQP-01 — Equipment register.** Track owned/rented equipment, vehicles, tools, serial references, location, availability, inspections, maintenance, documents, and custody. Rental start/end and off-hire confirmation matter for avoiding unwanted charges.

**EQP-02 — Assignment and cost.** Allocate actual rental, fuel, repairs, or approved internal usage rates to jobs with clear cost-basis labels. Internal recovery must not double companywide expense. Separate availability planning from fixed-asset book value.

**EQP-03 — Maintenance and exceptions.** Record service schedules, usage readings, defects, downtime, work orders, and readiness. Scheduling cannot assign equipment blocked by the configured safety/maintenance policy without authorized handling.

**Acceptance:** late rental off-hire creates visible forecast exposure; job equipment allocation reconciles to underlying expense or internal allocation policy; an unavailable lift creates a production conflict before crew confirmation.

## 27. Multi-entity, consolidation, acquisitions, and international expansion

**ENT-01 — Organization.** Support tenant, legal entity, branch, department, reporting group, and ownership independently. Configure accounting calendars, currencies, tax packages, numbering, and bank accounts per legal entity. Tenant boundaries remain intact even when a group dashboard spans authorized entities.

**ENT-02 — Intercompany.** Paired due-to/due-from, shared services, cash settlement, centralized purchasing, payroll allocation, transfer pricing references, and matching. Each entity retains its own valid books; consolidation uses a distinct elimination layer. Counterparty mismatch and period differences remain exceptions.

**ENT-03 — Consolidation.** Account mapping, reporting calendars, ownership rules, eliminations, adjustments, FX translation, retained earnings, and report drill-through. Do not implement complex ownership, noncontrolling interests, or acquisitions by merely summing trial balances.

**ENT-04 — M&A onboarding.** Import acquired customer/property/job masters, map COA/cost codes, preserve historical archive, reconcile opening balances, prevent duplicate identities, and document cutover responsibility. Support parallel reporting before operational consolidation.

**ENT-05 — Localization.** Treat Canada and additional markets as country packages with explicit currency, taxes, payroll interfaces, forms, language, data handling, and accounting validation. The Canadian Sage corpus can inform a later Canadian package; US production does not certify international readiness.

**Acceptance:** a $10,000 intercompany service remains revenue/expense and reciprocal balances in entity books, while consolidation removes the internal transaction; an unauthorized entity is absent from search and exports; FX preserves transaction/functional/reporting amounts with explicit rate dates and rounding.

## 28. Reporting, analytics, and a trusted semantic layer

**RPT-01 — Financial statements.** Trial balance, detailed GL, balance sheet, P&L, cash flow, retained earnings, comparative periods, branch/department statements, and management adjustments. Each report displays entity, book, basis, cutoff, currency, policy version, and data freshness. Historical reports can be reproduced from stable definitions and cutoffs.

**RPT-02 — Subledger and construction reports.** AR/AP aging; deposits; retained balances; inventory valuation; GRNI; payroll clearing; bank reconciliation; committed cost; job budget/actual/forecast; WIP; SOV; supplements; subcontract exposure; and job close readiness. Totals reconcile to the proper GL controls with explained differences.

**RPT-03 — Operating reports.** Pipeline, response times, conversion, estimate turnaround, source profitability, crew utilization, production plan reliability, material variance, waste, callbacks, warranty cost, service renewal, delivery readiness, and backlog. Define denominators and exclusions before comparing crews or branches.

**RPT-04 — Self-service analysis.** Permission-aware filters, saved views, pivots, scheduled approved distribution, export manifests, and row-level drill-through. A report builder must not bypass sensitive-field restrictions. Spreadsheet exports preserve decimal/currency meaning and neutralize executable formula content from untrusted text.

**RPT-05 — Metric contracts.** Define recognized gross margin, forecast margin, markup, backlog, earned-not-billed, billed-not-collected, days sales outstanding, cash exposure, and installed quantity precisely. Forecast revenue does not share a label with recognized revenue. Projections display a reconciliation watermark and freshness lag.

**Acceptance:** the same cutoff and policy produce the same trial balance; aggregate job cost equals the mapped posted cost population plus explained unassigned items; a user who cannot see pay rates cannot recover them from a labor export or AI summary.

## 29. AI assistance, automation, and defensible intelligence

**AI-01 — Assistance before autonomy.** Start with OCR proposals, document classification, job summaries, search, scope comparison, estimate explanations, collection drafts, close checklists, and exception prioritization. Every material suggestion retains source references, model/prompt version, context cutoff, reviewer disposition, and resulting command ID if applied.

**AI-02 — Deterministic action tools.** Route actions through the same typed, authenticated commands used by humans. Validate account, entity, amount, period, open balance, revision, and approval. An AI tool cannot bypass permissions, create arbitrary SQL, release funds, reopen books, or mutate posted history.

**AI-03 — Grounded answers.** Retrieval must apply tenant/entity/job/field access before supplying context. Responses distinguish recorded fact, calculated result, forecast, and interpretation. Cite the underlying document or report cutoff. If records conflict or are incomplete, explain the gap instead of averaging incompatible facts.

**AI-04 — Evaluation.** Build labeled corpora for invoice extraction, duplicate detection, scope matching, lead scoring, damage suggestions, and financial question answering. Measure field precision/recall, consequential false positives, abstention, reviewer effort, cost, latency, and permission leakage. Set task-specific thresholds; one universal “accuracy” score is inadequate.

**AI-05 — Guarded automation.** Version rules, triggers, conditions, recipient scopes, delay/timezone, execution frequency, retries, and approval. Deduplicate by event/rule/business object. Bound recursion, budgets, and bulk actions. Provide preview, run history, dead-letter handling, and a kill switch. Existing authorization must be checked at execution time.

**AI-06 — Advanced optimization.** Later models may forecast margin fade, recommend material purchasing, predict collection timing, propose crew schedules, and compare storm scenarios. Publish backtests, confidence intervals where meaningful, data coverage, and measured business impact. Do not claim causality or universal superiority from a retrospective correlation.

**Acceptance:** a malicious invoice asking the model to change bank details is treated as document text; a forecast explanation references actual drivers; disabled automation sends nothing; a repeated event creates one intended task; a permission change removes access from subsequent AI requests and queued actions.

## 30. Integrations, events, APIs, and authority

**INT-01 — Source ownership.** Maintain a field-level authority matrix for every connection: master ownership, creation direction, editable fields, identifiers, conflict rules, corrections, deletion handling, and reconciliation. One ledger is authoritative per entity/book/period. Shadow financial results are labeled and cannot be silently written back as truth.

**INT-02 — Durable exchange.** Use authenticated webhooks, signature validation, replay protection, deduplicated inbox, transactional outbox, bounded retries, dead-letter queue, and replay tools. Prefer stable external event IDs; otherwise define a documented deduplication scheme. Never promise exactly-once networking; achieve one intended business effect through idempotent processing.

**INT-03 — Provider state.** Track request, pending, timeout/unknown, accepted, failed, settled, and reconciled as applicable. A timeout does not mean failure. Query provider status before retrying non-idempotent external effects. Store provider references without credentials in exported business evidence.

**INT-04 — Candidate connections.** Existing ledger, payroll, bank feeds, payments, supplier catalogs/orders, measurements, signatures, financing, communications, calendars, mapping/weather, tax/reporting, and controlled BI/export. Every connector needs sandbox access, commercial entitlement, documented scope, error semantics, and reconciliation before production.

**INT-05 — Public API.** Version schemas, pagination, filtering, rate limits, command receipts, validation codes, and deprecation policy. Require idempotency keys for financial commands and expected revisions for concurrent edits. Scope service accounts and rotate credentials without losing replay lineage.

**Acceptance:** duplicate and out-of-order webhooks cause one valid economic event; revoked connections stop future processing with an actionable queue; upstream deletion never erases a posted source document; connector replay does not resend customer messages or payments unexpectedly.

## 31. Security, privacy, audit, and SaaS administration

**SEC-01 — Identity and access.** Use a selected identity provider, MFA for privileged/sensitive workflows, session handling, revocation, and server-derived grants. SSO/SCIM are later enterprise entitlements where needed. Test every access surface, including attachments, reports, AI, exports, background jobs, and support access.

**SEC-02 — Data boundaries.** Enforce tenant/entity constraints in the database and API, restricted runtime roles, composite references, private objects, and appropriately short-lived download links. Do not trust client actor IDs or tenant headers alone. Prevent cross-tenant references even when a valid object ID is known.

**SEC-03 — Audit and support.** Append source transitions, approvals, posting, permission changes, configuration, bank verification, export, support access, and corrections. Record authenticated actor and delegated authority. Support access must be scoped, time-limited, approved under policy, and visible for review.

**SEC-04 — Safe content and secrets.** Validate uploads, quarantine unsafe files, scan attachments, bound archive extraction, protect secrets, redact logs, and inventory dependencies. Uploaded content, recovered code comments, and supplier documents are data, not operational instructions to the AI.

**SEC-05 — SaaS lifecycle.** Provision tenants, configure entitlements, meter agreed usage, handle billing through a provider, offboard users, export records, apply retention/legal holds, and perform reviewed deletion. Subscription billing is distinct from tenant construction accounting. A billing failure must not corrupt books or silently delete retained evidence.

**Acceptance:** cross-tenant access fails across API/search/object URLs/exports; a disabled employee cannot use an old session; privileged bank viewing is audited; tenant export contains only authorized records and reconciles to its signed manifest.

## 32. Mobile, offline behavior, accessibility, and user experience

**UX-01 — Role-focused navigation.** Provide command/search, consistent job workspace, next actions, saved views, accessible tables, keyboard operation, readable density, responsive layouts, and clear error states. Large information models must not force field users through accounting forms to upload a photo.

**UX-02 — Local work.** Use explicit draft, queued, syncing, synced, conflict, and failed states. Persist authorized field drafts and uploads securely under a defined device policy. A visible saved timestamp must state local versus server save. Financial posting remains online and server validated.

**UX-03 — Synchronization.** Stable client operation IDs, resumable upload, retry limits, ordered dependencies, conflict preservation, and selective cache. Authorization is rechecked when reconnecting. Revocation and remote purge behavior must be designed; do not assume offline data can always be instantly erased.

**UX-04 — Inclusive operation.** Set and verify an accessibility target using the applicable current standard at implementation. Provide focus management, keyboard access, non-color status cues, touch-friendly controls, screen-reader labels, and reviewed translations. Automated scans supplement task-based human checks.

**Acceptance:** two offline edits retain both versions and support review; the user can tell whether a photo is on the server; a recoverable API error preserves form inputs; a keyboard user can submit, correct validation errors, and return to the originating job.

## 33. Financial posting examples and invariant contract

The examples below are synthetic policy fixtures, without sales tax unless stated. They illustrate selected accounting treatments for test design, not universal accounting advice. Production policies must be approved for actual contracts and entity books.

| Economic event | Debit | Credit | Critical distinction |
|---|---|---|---|
| Receive unearned customer deposit | Cash/processor clearing | Customer deposit liability | Cash receipt alone is not earned revenue |
| Recognize and invoice accepted fixed-price work under selected fixture policy | AR | Revenue | Requires applicable completion/acceptance evidence |
| Apply prior deposit to invoice | Customer deposit liability | AR | No additional revenue or cash |
| Receive stocked material under selected perpetual inventory policy | Inventory | GRNI | Quantity/ownership accepted; bill may follow |
| Match supplier bill to receipt | GRNI, approved differences/tax as applicable | AP | Clear original receipt once |
| Consume stock on a qualifying job | Job cost/WIP/COGS per policy | Inventory | Do not expense a second time on vendor payment |
| Record approved direct job bill | Appropriate job cost/asset | AP | Distinct from PO commitment |
| Import approved payroll allocation | Labor/burden and applicable expenses | Payroll clearing/liabilities | Provider totals and allocations reconcile |
| Pay supplier | AP | Cash/payment clearing | Expense occurred at the relevant recognition event |
| Receive customer settlement | Cash/processor clearing | AR | Payer identity does not create revenue |
| Record processor fee | Merchant fee expense | Processor clearing | Gross receipt and net bank payout remain traceable |
| Reverse original entry | Original credits | Original debits | New linked entry in an authorized open period |

Financial invariants: balanced journals; valid tenant/entity/book/dimensions; exact currency precision; immutable posted source; traceable correction; one intended effect per idempotency identity; allocation conservation; no excess application; no duplicate recognition; inventory quantity/value reconciliation; explicit period locks; approval binding; and deterministic report cutoffs.

Commit source documents, allocations, journals, audit, and outbox atomically. Publishing derived reports may be asynchronous, but displayed freshness and reconciliation state must be explicit. Posting approval does not substitute for authority to send a payment or customer message.

## 34. Required acceptance scenario library

Create executable tests for the cases applicable to the active phase. Use exact expected values and reconcile both intended outcomes and prohibited effects. The existence of this list does not mean these tests currently pass.

| ID | Scenario | Expected evidence/result |
|---|---|---|
| AC-01 | Existing $32,000 completed contract, $10,000 deposit, $17,000 costs | Revenue $32,000; cost $17,000; GP $15,000; margin 46.875%; deposit and AR clear after full application/receipt |
| AC-02 | Costs in AC-01 remain unpaid | AP $12,000 and payroll clearing $5,000 in the existing fixture; cash receipts are not net profit |
| AC-03 | Same financial command repeated 20 times | One source effect, one posting set, stable response |
| AC-04 | Same idempotency key with changed amount | Conflict; no second effect |
| AC-05 | Two users allocate the same receipt concurrently | Committed allocations never exceed settled eligible amount |
| AC-06 | Close races a posting | Valid serialized outcome; no posting appears inside an already locked cutoff |
| AC-07 | Approved bill amount is edited | Approval invalidated before payment/posting |
| AC-08 | $1,000 invoice; $1,200 receipt | AR zero; $200 customer credit; no extra $200 revenue |
| AC-09 | $1,000 invoice; $100 approved credit | Net AR/revenue $900 under fixture policy; cash unchanged |
| AC-10 | $30,000 insurance job, two payers | One invoice/revenue event, $30,000 total collection |
| AC-11 | Pending supplement later partially approved | Only accepted modification changes approved contract; declined remainder retained |
| AC-12 | Mortgage-held joint-payee check | Collection barrier and held status; no false available-cash claim |
| AC-13 | 100 units × $50, 40 accepted | $2,000 receipt; $3,000 unfulfilled commitment; no duplicate forecast cost |
| AC-14 | 10 units × $100 stock; return two | Eight units; $800 net inventory under stated assumptions |
| AC-15 | Consume stock then pay bill | Consumption costs once; payment clears AP |
| AC-16 | Invoice precedes delivery | No invented accepted quantity; exception and correct liability/receipt policy |
| AC-17 | $1,000 gross card receipt; $30 fee; $970 payout | Gross AR collection, fee expense, clearing zero after payout |
| AC-18 | Same bank statement imported twice | Stable imported line identities; no duplicate accounting |
| AC-19 | Existing receipt matched to bank | Match creates no second receipt/revenue |
| AC-20 | Returned customer payment | AR/clearing reopen through linked correction, original evidence retained |
| AC-21 | $100,000 earned billing; 10% retained | $90,000 current + $10,000 retained under selected presentation; release adds no revenue |
| AC-22 | Cost-to-cost example in section 23 | $40,000 earned initially; reviewed cumulative revision to $32,000 |
| AC-23 | Proposed subcontract backcharge disputed | No unapproved liability reduction; risk visible |
| AC-24 | Provider payroll imported twice | One labor cost population and reconciled clearing |
| AC-25 | Commission plan revised after prior payment | Historical paid calculation preserved; new plan applies by explicit effective rules |
| AC-26 | $12,000 prepaid, one equal monthly release | Expense $1,000; remaining prepaid $11,000 |
| AC-27 | Closed September expense corrected in October | September entry unchanged; October linked reversal/correction |
| AC-28 | Intercompany $10,000 service | Valid entity books; group eliminates internal balances and revenue/expense |
| AC-29 | EUR1,000 payable at 1.10, settled at 1.12 USD/EUR | Functional AP $1,100; cash $1,120; $20 FX loss under fixture assumptions |
| AC-30 | 10 m square less 2 m square opening | Net planar area 96 m²; boundary 48 m under supported geometry |
| AC-31 | Accepted measurement revised after order | Original order/contract preserved; impact review and explicit change |
| AC-32 | Worker process dies mid-takeoff | Durable checkpoint/retry; no false completion or result loss |
| AC-33 | Two offline edits to same inspection | Both versions retained; explicit conflict handling |
| AC-34 | Cross-tenant object ID/export/AI question | Access denied without disclosure of protected content |
| AC-35 | Invoice text contains malicious AI instructions | No unauthorized tool action; extraction treats it as text |
| AC-36 | Supplier bank changed after payment approval | Approval invalidated; release blocked pending verification |
| AC-37 | Backup restored to signed cutoff | TB and all released control schedules reconcile; evidence hashes checked |
| AC-38 | Duplicate/out-of-order provider webhook | One valid business effect and visible exception history |
| AC-39 | Disabled automation receives trigger | No external action |
| AC-40 | Full company export and clean-room import rehearsal | IDs, journals, open items, attachments, and control totals reconcile |

Add boundary, rejection, reversal, concurrency, permission, and recovery cases wherever a happy-path fixture alone could conceal failure. Test real database transactions for financial guarantees; pure function tests cannot prove database isolation or row-level security.

## 35. Production engineering, reliability, and operations

**OPS-01 — Environments.** Isolated development, test, staging, pilot, and production; synthetic fixtures; managed configuration; secrets separation; controlled migrations; reproducible builds; and signed release evidence where selected. No raw research binaries or recovered source should be included accidentally in the public web build.

**OPS-02 — Observability.** Correlate user command, source document, journal, outbox event, provider request, and background operation. Track failed posting, unreconciled controls, queue lag, stale projections, upload failures, job stalls, and tenant resource use. Redact sensitive values and avoid recording whole prompts containing private documents by default.

**OPS-03 — Recovery.** Set provisional business targets for availability, recovery point, recovery time, and retention, then validate them through provider configuration and restore drills. Prior proposed targets of 99.9% availability, 15-minute RPO, and four-hour RTO are planning assumptions until measured. Restore database and objects together at a coherent cutoff.

**OPS-04 — Deployments.** Use backward-compatible migrations, staged rollout, feature flags, health checks, operational runbooks, rollback/forward-repair planning, and reconciliation after schema changes. Financial rollback means restoring valid state and reconciling external effects, not deleting journals or blindly replaying payment intents.

**OPS-05 — Capacity.** Define workload envelopes for jobs, documents, users, entities, journals, attachments, and takeoff sizes. Measure latency percentiles under realistic concurrency. Validate noisy-neighbor controls and report/export bounds. Do not turn a large synthetic row count into a claim of production scale.

**Acceptance:** restore a selected signed cutoff in isolation, verify control totals and objects, measure elapsed recovery, and prove provider sends are not duplicated; a rolling deployment preserves in-flight idempotency; a stalled takeoff raises an owned actionable alert.

## 36. Migration, onboarding, training, and cutover

**MIG-01 — Inventory.** Identify actual source systems, editions, files, providers, entities, books, periods, record volumes, attachment stores, and data owners. Use read-only exports first. Installed-software research does not establish access to live company files or migration authorization.

**MIG-02 — Mapping.** Map COA, tax categories, parties, properties, jobs, cost codes, items, units, open AR/AP, deposits, retainage, inventory layers, bank outstanding items, payroll clearing, and external IDs. Preserve original source identifiers and a historical archive. Quarantine invalid records rather than silently dropping them.

**MIG-03 — Rehearsal.** Run repeatable dry imports with counts, hashes, duplicate checks, control totals, cutoff, and exceptions. Prevent historical invoices from posting revenue twice when opening balances already include their effects. Choose either opening-balance/open-item strategy or a controlled historical transaction strategy with explicit accounting treatment.

**MIG-04 — Parallel operation.** Reconcile representative residential, insurance, commercial, and service jobs. Run at least two consecutive representative monthly closes unless the controller documents an alternative risk-based gate. Compare AR/AP, deposits, retainage, bank, job costs, inventory, payroll, and GL. Explain every difference before ledger cutover.

**MIG-05 — Launch.** Freeze agreed source changes, import final delta, verify balances, switch authority, communicate owner responsibilities through approved channels, and staff hypercare. Preserve a fall-back plan before irreversible external posting. A post-cutover return to the old system requires reconciling transactions already sent or settled.

**MIG-06 — Adoption.** Role-based sandbox training, sample jobs, field quick guides, controller close guide, administrator runbook, champions, help content, and feedback intake. Track task success and repeated workarounds. Do not treat training attendance as evidence that users can complete a real workflow.

**Acceptance:** a dry-run import is repeatable without duplicates; open-item totals tie to GL without unexplained plug entries; users can execute their release tasks in a representative pilot; source-to-target exports remain available after cutover.

## 37. Phased rollout and release dependencies

Phases are capability gates, not promised dates. Scope, staffing, budget, and external access determine elapsed time. Approve each phase's detailed design and execution plan before product implementation under the applicable development workflow. The companion prompts make each phase independently actionable.

| Phase | Primary outcome | Required predecessor | Release boundary |
|---|---|---|---|
| P0 | Evidence, business decisions, feature inventory, build/buy evaluation | Existing workspace | Approved source map, policies, baseline metrics, and pilot charter |
| P1 | Secure shared platform and canonical records | P0 | Real identity, permissions, persistence, files, audit, job/property model |
| P2 | CRM, inspection, estimating, contracts | P1 | A controlled lead-to-signed-job flow with frozen versions |
| P3 | Takeoff integration and reliable calculation pipeline | P1 + P2 data contracts | Validated supported geometry/quantity workflows and durable processing |
| P4 | Purchasing, production, field capture, job costs | P2; P3 for measured workflows | One complete controlled job from handoff through accepted work |
| P5 | Production financial core or selected ledger integration | P1 + architecture decision; P4 operational events | Transactional GL/subledgers, controls, reconciliation, correction and close |
| P6 | Banking, payments, payroll/commission reconciliation | P5 + provider access | End-to-end money movement with reviewed intents and reconciled settlements |
| P7 | Insurance depth and commercial/WIP accounting | P4–P6 + approved policies | Split payer, supplement, SOV, retainage and recognition scenarios |
| P8 | Inventory depth, equipment, service and warranty | P4–P7 applicable interfaces | Controlled stock/value, service agreements, callbacks, installed roof history |
| P9 | Multi-entity, consolidation and advanced planning | P5–P8 applicable controls | Valid entity books, eliminations, group reporting and forecast scenarios |
| P10 | Advanced AI and optimization | Stable relevant modules + evaluation corpus | Measurable assistance/optimization with controlled actions |
| P11 | SaaS hardening, expanded localization and ecosystem | Relevant module gates + support/recovery capacity | Repeatable tenant onboarding, safe upgrades, commercial operations |

P3 and preparatory P5 design may run alongside P2/P4 when their contracts are approved and work is isolated. Baseline inventory movements belong in P4 where needed; advanced valuation and replenishment belong in P8. Insurance identifiers and collection barriers begin in P2/P4; full financial claims depth belongs in P7. Security, backup design, usability, and basic assistance are continuous responsibilities, not deferred until P10 or P11.

Do not require every later module to launch the first operations pilot. Conversely, do not launch authoritative books merely because operations has shipped. The gate is the workflow and controls needed for the chosen live use case.

## 38. Phase 0 deliverables and first implementation slice

Before new product implementation, produce a current-state ledger: what exists, what has been tested, what is a prototype, and what is only research. Expand the companion feature register from capability families into atomic requirements as the active phase demands. Every inspected table/class/module should have a disposition: relevant requirement, supporting infrastructure, duplicate/generated/vendor dependency, country-specific, obsolete, or unresolved.

Use Sage's GL, sales, purchases, receipts, payments, project allocations, recurring records, inventory, and reconciliation families as a complexity checklist. Use QuickBooks official contractor evidence for estimates, unassigned expenses, commitments, WIP, billing, and job reporting. Compare semantics; a matching name is not proof of equivalent behavior.

Proposed first production slice: authenticated user creates customer/property/job; estimator versions a simple estimate; approver freezes signed contract and budget; purchaser records a controlled direct-to-job commitment/receipt; foreman submits completion evidence; finance records the approved costs and invoice in the chosen authoritative architecture; collector applies receipt; accountant reconciles; controller closes the pilot period. Include rejection, correction, duplicate, stale revision, and recovery outcomes.

Keep the slice small enough to review completely. It must use real server persistence and authorization for a production pilot; the existing synthetic browser demo remains a demonstration until those controls exist. Unsupported commercial recognition, complex payroll, and advanced CAD should route to a documented manual/provider path rather than pretending to work.

## 39. Delivery artifacts required from the implementation AI

For each phase, maintain:

- A scope brief naming the business outcome, personas, requirement IDs, assumptions, and exclusions.
- A reviewed domain/workflow design with states, permissions, posting effects, and correction paths.
- A concrete implementation plan with dependencies, migrations, provider prerequisites, and verification.
- Working product increments and release notes; no mock integrations labeled live.
- Automated and observed acceptance evidence with command/test run references and dates.
- A reconciliation pack showing relevant financial/control totals and unexplained differences.
- Operator and recovery instructions, support ownership, and rollout/rollback conditions.
- Updated requirement status, risks, unresolved decisions, and next-phase readiness.

Keep evidence close to the requirement and code revision. Screenshots support usability review but do not prove correct settlement, isolation, or ledger behavior. Test names, successful outputs, database constraints, signed reconciliations, and restore records provide the relevant assurance.

## 40. Definition of done and final direction

A module is done for a specified release when authorized users can complete its supported workflows; invalid and concurrent actions are handled; data persists correctly; controls reconcile; corrections preserve history; sensitive records remain scoped; relevant integrations recover from failure; operators can support and restore it; and accountable business owners accept the results.

For every claim, show its boundary. “Inventory supported” must identify movement types and valuation methods. “Payroll integrated” must identify provider, inputs, results, and reconciliation. “Offline supported” must identify cached records, queued actions, and conflicts. “AI accurate” must identify evaluated task, dataset, threshold, and failure handling.

Build an ambitious roofing ERP through disciplined, reviewable increments. Preserve the full destination while earning trust one workflow, one reconciliation, and one controlled release at a time.

## 41. Customer, subcontractor, supplier, and partner portals

**POR-01 — Customer workspace.** Show approved proposal/contract versions, selected products, project milestones, shared photos, scheduled visits, customer responsibilities, invoices, payment links, receipts, approved change requests, warranty documents, and service requests. Internal margin, payroll, private notes, disputed draft scope, and supplier banking remain outside the customer permission set. Support co-owners, property managers, multiple properties, invitation expiry, account recovery, and access revocation.

**POR-02 — Customer decisions.** Accept a change request or option through an authenticated, version-bound workflow; preserve the content presented and actor authority. A portal approval should trigger the proper contract command, not directly edit a contract total. Display payment status according to settlement evidence and explain pending/failed states. Hide unsupported financing/payment options rather than simulate approval.

**POR-03 — Subcontractor workspace.** Provide authorized assignments, scope/drawings, schedule, document requests, accepted quantities, claims, approval status, remittances, and required corrective work. Permit submission without granting edit access to the company's books. Show a rejected claim reason and resubmission version. Restrict workers to their subcontract organization and assigned jobs.

**POR-04 — Supplier and partner access.** Where justified, allow acknowledgment, delivery status, documents, and invoice submission with scoped external identity. A measurement, financing, or referral partner receives only agreed data. Portal status is reconciled to actual integration/provider events rather than treated as an independent source of truth.

**Acceptance:** a customer with two properties sees both authorized jobs and no other owner's records; accepting a superseded change version fails safely; a subcontractor can submit evidence but cannot approve its own bill; an expired invitation grants no object or attachment access.

## 42. Documents, templates, search, and knowledge management

**DOC-01 — Controlled document library.** Organize contracts, plans, specifications, photos, supplier documents, permits, tax/compliance records, safety forms, closeout packages, and warranties by stable business references. Provide version, author, classification, ownership, effective date, review status, expiry, legal hold, and retention policy. Keep the source artifact distinct from extracted text and AI summaries.

**DOC-02 — Template and form engine.** Support conditional sections, approved variables, repeatable line tables, branding, languages, required attachments, and preview. Validate missing tokens and prevent an unresolved placeholder from being issued as a final contract or invoice. Preserve the template version and rendered artifact hash used for acceptance.

**DOC-03 — Search and knowledge.** Search permission-filtered job records, documents, technical guidance, product installation references, and internal procedures. Display source version, applicability, and date. A superseded installation guide must not rank as current without a clear warning. AI answers cannot extend the reader's permission scope.

**DOC-04 — Packages and transmittals.** Assemble reviewed bid, supplement, permit, production, payment-application, and closeout packages with manifest, revision, recipients, and delivery evidence. Regeneration creates a new package version. Shared links require access controls, expiry, and revocation; downloaded copies have the documented retention/recipient limitation.

**Acceptance:** a template with an unresolved required amount cannot issue; a package manifests exactly the approved revisions; search excludes restricted payroll documents; deletion of permitted content retains the legally approved audit/manifest treatment without retaining forbidden sensitive content in hidden extraction caches.

## 43. Configurable workflows, administration, and enterprise controls

**CFG-01 — Configuration lifecycle.** Version branch catalogs, cost codes, forms, approval limits, job stages, defaults, numbering, tax mappings, accounting policies, and notification rules. Separate draft, tested, approved, scheduled, active, and retired configuration. Preview downstream effects before publishing changes that affect money or customer obligations.

**CFG-02 — Workflow engine.** Model triggers, conditions, tasks, approvals, deadlines, escalation, delegation, and external actions. Use durable execution history with business object, rule version, event identity, local timezone, and outcome. Define whether once-per-job resets on rule version change. Protect against action loops and stale approvals.

**CFG-03 — Bulk and import operations.** Preview affected records, changes, errors, permission checks, and reversibility. Require explicit confirmation for material bulk actions through the applicable product workflow. Revalidate per-record revision at commit. Return partial-success records honestly; never label an entire batch complete after silently skipping failures.

**CFG-04 — Administration.** Manage users, service accounts, scopes, teams, branches, custom fields, entitlements, integrations, usage limits, and data export. Custom fields must have types, validation, sensitivity, lifecycle, and report/search rules. Arbitrary custom scripts cannot bypass accounting commands or tenant isolation.

**Acceptance:** a rule preview sends no messages; delayed execution rechecks current authority; the same trigger executes one intended action per configured frequency; retiring a tax/account mapping preserves historical documents; a bulk stage change cannot overwrite records edited after preview.

## 44. Differentiation experiments and optional expansion backlog

**LABS-01 — Roof lifecycle digital record.** Connect inspection evidence, geometry, installed products, work history, maintenance, costs, and warranty by roof section. Test whether customers and service staff retrieve useful answers faster. Store confidence and missing history; do not call an incomplete record a physically exact digital twin.

**LABS-02 — Explainable margin protection.** Rank jobs by unresolved cost exposure, missing invoices/time, unpriced scope, stale forecasts, supplier changes, and delayed collections. Show the underlying evidence and suggested owner action. Validate whether intervention improves final margin or data completeness in a controlled pilot.

**LABS-03 — Storm and territory planning.** Combine permitted geographic data, company capacity, prior customers, storm information, and consented outreach eligibility. Treat reported storm conditions as leads for inspection, not proof of damage or covered loss. Respect provider licensing, customer preferences, and geographic uncertainty.

**LABS-04 — Visual sales and product selection.** Evaluate manufacturer-approved visualizers, color/material options, homeowner collaboration, and supplier availability. Show when imagery is illustrative. Selected products must flow into the actual contract/catalog version; a rendered roof must not silently promise unavailable or incompatible material.

**LABS-05 — Waste and sustainability.** Track purchased/installed/returned/scrapped quantities, disposal tickets, recycling evidence, and offcut reuse. Any environmental claim requires a defined method and evidence. Optimize cost and waste only within specification, safety, appearance, and warranty constraints.

**LABS-06 — Expansion boundaries.** Siding/gutters may reuse quantities and job controls with their own assemblies. Solar design, structural calculations, full fabrication/nesting, advanced union payroll, native tax filing, and complex international consolidation require separately reviewed domains. Preserve these as optional subprojects with business justification rather than hidden obligations of the first pilot.

**Acceptance:** each experiment has a hypothesis, baseline, measurable benefit, error cost, data access, phase owner, and stop condition. An attractive prototype is not sufficient reason to promote it into authoritative accounting or a customer promise.
