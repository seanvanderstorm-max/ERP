# Roof — product specification and delivery contract

Date: 2026-10-15. Status: discovery baseline plus an executable synthetic-data demonstration. The website is not an authoritative accounting system. The following requirements are the production acceptance contract, not claims that every requirement is implemented.

## Intended outcome

Help a roofing company understand what it has sold, spent, committed, earned, billed, collected, and still owes for each roof. Connect lead → inspection → measurement → estimate → contract → budget → purchasing → production → actual costs → changes/supplements → invoice → collection → reconciliation → close → warranty → consolidation. Preserve evidence and the accounting dimensions throughout.

Measure success by fewer unreconciled dollars, faster month-end close, fewer missing job costs, faster collection, and field submission completion. Discovery must establish baselines and signed targets; initial proposals are zero unexplained control-account variance, 100% traceable posted entries, and at least 95% of pilot field submissions synchronized within one business day when connectivity returns. These are targets, not measured outcomes.

## Decision register

| ID | Decision / assumption | Working position | Owner / decision gate |
|---|---|---|---|
| D01 | Internal tool or unrelated-tenant SaaS | Pilot one company; preserve tenant boundaries from inception; SaaS later | Sponsor; before commercial contracts |
| D02 | Market / currency | US-first, USD functional currency; residential replacement, restoration, commercial, repair and maintenance | Controller + operations; discovery |
| D03 | Existing systems | Unknown; current authoritative ledger remains authoritative during pilot | Controller; before migration mapping |
| D04 | Entities / branches | Unknown actual count; synthetic multi-entity model | Sponsor; before provisioning |
| D05 | Employees / subs / revenue / transactions | Unknown; benchmark targets are engineering workloads only | Finance + payroll; capacity sizing |
| D06 | States / countries | Unknown; no jurisdiction package claimed | Controller; tax/payroll configuration |
| D07 | Cash / accrual | Accrual core; cash-basis reports need a separate validated transformation | Controller / CPA; report sign-off |
| D08 | Contract types / insurance percentage | Fixed-price accepted-completion fixture first; other policies explicit | Controller + estimator; contract setup |
| D09 | Payroll / payment / bank providers | Undecided; use provider reconciliation, hosted payment collection | Payroll + treasury; connector procurement |
| D10 | Suppliers / measurements / signatures | Candidate APIs require sandbox and commercial-access validation | Purchasing + sales; connector gate |
| D11 | Migration | Opening balances + open items + immutable historical archive proposed | Controller; cutover rehearsal |
| D12 | Budget / staffing / deadline | Unknown; use effort model below, no fixed total promised | Sponsor; phase commitment |
| D13 | Hosting | Netlify hosts the synthetic demo; production API/DB/IdP not provisioned | Security + engineering; production gate |
| D14 | Data retention / support access | Contractually defined; time-limited, approved support access | Security + legal; production gate |

These unknowns do not block the synthetic vertical slice. They do block live books, real payments, production identity, tax/payroll decisions, migration, and committed delivery estimates.

## First vertical slice

Actors: estimator signs the job; AR records deposit; AP codes and submits supplier bills; controller approves; project manager supplies completion evidence; AR invoices and applies receipts; accountant reconciles statement lines; controller reviews job P&L and trial balance.

Preconditions: synthetic tenant/entity/branch, open accounting period, approved chart of accounts and policy `roof-us-completion-v1`, distinct preparer/approver roles in production, source IDs, stable idempotency keys. One roofing square is exactly 100 square feet; packaging conversions are SKU-specific.

1. Sign $30,000 contract: contract state changes, zero journal effect.
2. Record $10,000 deposit: cash debit / customer-deposit liability credit.
3. Approve $8,000 installed direct-to-job materials: material expense debit / AP credit.
4. Approve $4,000 subcontract work: subcontract expense debit / AP credit.
5. Import simplified $5,000 fully burdened labor: labor expense debit / payroll clearing credit.
6. Approve $2,000 change: revised contract $32,000, zero journal effect.
7. Accept completion and invoice $32,000 under this fixture's policy: AR debit / revenue credit.
8. Apply $10,000 deposit: deposit liability debit / AR credit.
9. Collect $22,000: cash debit / AR credit.
10. Match $10,000 and $22,000 statement lines to existing receipts. Matching creates no second receipt or journal.
11. Trace the resulting $15,000 gross profit, 46.875% margin, zero AR/deposits, $12,000 AP, $5,000 payroll clearing, and $32,000 cash to journal lines. Cash receipts are not net cash profit while costs remain unpaid.

Normal exceptions: reject duplicate IDs with changed payload; return prior result for identical retries; deny closed-period posting; reject over-application or cross-entity references; retain drafts on failed validation; corrections link reversal and replacement. Production posting must commit source state, journal, subledger, audit, and outbox atomically. Browser demo state cannot establish server isolation, concurrency, or ACID guarantees.

## Persona journeys and authority

All production grants combine tenant, legal entity, branch, job, document, action, and sensitive field. A role name alone grants nothing outside its scope.

| Workspace / persona | Journey and permitted action | Restricted authority |
|---|---|---|
| Owner / CEO | Portfolio → branch variance → job evidence → action owner | Treasury release follows separate role |
| CFO / controller | Reconcile controls → review WIP → approve journals → sign close | Cannot silently alter posted history |
| Accountant | Import / match / propose journals → explain variance | No self-approved material adjustments |
| AP clerk | Capture bill → duplicate check → code job → submit | Cannot verify own vendor bank change or release payment |
| AR / collections | Invoice queue → dispute/barrier → payer receipt → allocation | Write-off requires controller approval |
| Treasury approver | Verified bank instructions → approved payment batch → release | Bank-change verifier must be independent |
| Estimator | Measurement → assembly version → price → approved proposal | Discount/margin threshold approval required |
| Salesperson | Lead → signed contract → commission evidence | No ledger posting or payroll rates |
| Project manager | Budget → commitments → forecast → completion evidence | Cannot turn pending changes into posted revenue |
| Production coordinator | Crew capacity → material readiness → work order → completion | No financial release authority |
| Purchasing manager | Requisition → approved PO → exceptions → vendor performance | Cannot bypass three-way match tolerance |
| Warehouse manager | Receive → locate → transfer → consume → count | Stock receipt and job consumption are distinct |
| Foreman | Assigned job → offline quantities/time/receipts/photos → submit | No payroll rates, company cash, or direct posting |
| Employee | Own time → corrections → approval status | No coworkers' compensation |
| Subcontractor | Assigned work → quantity claim → compliance → payment status | No other subcontractors' costs |
| Service dispatcher | Intake → priority → technician → customer completion → billing readiness | Revenue approval stays in finance |
| Customer | Own contract → approved changes → invoice → hosted payment | Payer/owner authorization enforced per document |
| External CPA / auditor | Read-only cutoff reports → evidence → traceable export | No write grant; export manifest logged |
| Tenant administrator | Invite/deactivate users → scope roles → policy configuration | No implicit cash release / reopen capability |
| Platform operator | Health → incident → approved expiring support grant | No standing access to tenant financial content |

Required independent approvals: material posting, payment release, changed vendor payment instructions, write-off, recognition-policy change, period reopen, and support access. Thresholds are configuration decided by the controller; no dollar threshold is invented here. Approval binds exact payload hash and revision and expires when either changes.

## Prioritized backlog with acceptance contract

Each row specifies priority/phase, actor/trigger, dependencies/preconditions, normal path, exceptions/approval, financial effect, report/event, and acceptance evidence. Detailed commands are in API-CONTRACTS.md.

| ID / priority | Feature; actor and trigger | Dependencies / normal path | Exception and approval | Financial / report / event; acceptance |
|---|---|---|---|---|
| F01 P0 / 1 | Identity and scoping; admin invites user | IdP + tenant/entity membership → scoped grant | Expired/mismatched scope denied; support grant approved | No GL; security audit; API/storage/export isolation tests |
| F02 P0 / 1 | Ledger; controller posts approved source | Period + COA + exact decimal + source revision → atomic posting | Unbalanced, closed period, altered retry rejected | GL + source + subledger + outbox; trial balance zero; rollback fault test |
| F03 P0 / 1 | AP; clerk submits bill | Vendor + job coding → duplicate check → approval → posting | Duplicate vendor invoice; bank change independent | Expense/AP; AP aging / BillPosted; control reconciliation |
| F04 P0 / 1 | AR/deposits; AR invoices/receives | Contract + recognition evidence → invoice → allocate deposit/receipt | Overpayment becomes credit liability; disputed invoice retained | AR, cash, deposits; aging / ReceiptAllocated; fixture exact |
| F05 P0 / 1 | Bank reconciliation; accountant imports statement | Unique bank external ID → match → reconcile | Duplicate import / timing difference; adjustment approved | Match has no GL; bank register / ReconciliationCompleted; zero unexplained difference |
| F06 P0 / 1 | Job costs and reporting; manager reviews forecast | Frozen original budget + actual journal lines + remaining obligations | Missing costs flagged; zero revenue margin undefined | Separate original/revised/actual/committed/forecast; report-to-GL test |
| F07 P0 / 1 | Close/reversal; controller closes period | Reconciliations + checklist + signoffs → lock | Reopen authority + reason; reversal in open period | Linked reversal, immutable history / PeriodClosed; all paths lock-tested |
| F08 P1 / 2 | Estimate/contract; estimator accepts proposal | Version assemblies, supplier price, quantities, square conversion | Discount/margin review; e-sign provider evidence | Freeze budget; no signing revenue / ContractApproved; version-preservation test |
| F09 P1 / 2 | Purchasing/receiving; warehouse receives PO | Approved budget/PO → partial receipt → bill match | Damage/backorder/return/tolerance exception approved | GRNI or stock distinct from consumption; ReceiptRecorded; partial-return test |
| F10 P1 / 2 | Insurance; collector advances supplement | Claim ↔ contractor contract ↔ debtor/payer; evidence checklist | Pending/denied supplement; joint-payee endorsement barrier | Approved change separate; split receipts no duplicate revenue; claim reconciliation |
| F11 P1 / 2 | Workforce/payroll/commissions; supervisor approves time | Crew/job allocation → provider import → clearing reconciliation | Piece rate/overtime inputs validated externally; commission clawback approval | Labor/clearing, commission obligations; provider-total reconciliation |
| F12 P1 / 2 | Field workflow; foreman records installation | Assigned jobs → local draft → visible queued/synced state | Offline conflict retains both versions; no offline posting | No GL until finance command; field-submission event; conflict replay test |
| F13 P1 / 3 | Commercial WIP/retainage; controller reviews contract | SOV + approved recognition policy + eligible costs | Zero estimate / anticipated loss → accounting review | AR/retained AR/contract asset/liability distinct; WIP tie-out and release fixture |
| F14 P1 / 3 | Inventory/equipment/assets; operations consumes/capitalizes | Locations + valuation + asset policy | Negative stock blocked; disposal/reserve approved | Stock/COGS/depreciation/asset GL; quantity and value reconciliation |
| F15 P1 / 3 | Enterprise/consolidation; group controller closes | COA mapping + paired intercompany + ownership | Mismatched counterparties/periods; reviewed elimination | Entity books preserved; consolidation book eliminations; matched fixture |
| F16 P2 / 3 | Service/warranty; dispatcher closes callback | Agreement + installed roof + warranty evidence | Coverage dispute/reserve review | Callback costs separate; optional reserve policy; service job P&L |
| F17 P2 / 4 | SaaS/localization; operator provisions tenant | Recovery + security + support ownership + billing provider | Region/package unsupported blocked | Entitlements distinct from accounting; tenant export/deletion rehearsal |
| F18 P2 / 4 | AI proposals; clerk requests suggestions | Permission-filtered evidence + deterministic validation | Untrusted document instructions ignored; human material approval | Proposal only; evidence/confidence/model stored; prompt-injection/false-positive evaluation |

## Metric catalog

Each result must carry entity, branch/job dimensions, currency, accounting basis, cutoff, policy version, last refresh time, and reconciliation state.

| Metric | Formula / source / exclusions |
|---|---|
| Revised contract | Original signed contract + approved modifications; excludes pending supplements and taxes excluded by policy |
| Actual cost | Posted job expense/COGS lines less linked reversals/credits; not PO totals |
| Remaining commitment | Approved obligation less fulfilled/cancelled portion already included in actuals; GRNI must be counted once |
| Forecast final cost | Actual + remaining committed cost not in actuals + uncommitted forecast cost to complete |
| Forecast gross profit | Revised contract − forecast final cost; overhead inclusion explicitly labelled |
| Gross margin | Gross profit / recognized revenue × 100; undefined at zero revenue; forecast margin uses revised contract explicitly labelled |
| Markup | Gross profit / cost × 100; undefined at zero cost |
| Earned revenue | Posted recognition under approved contract policy; independent of invoice and cash |
| Billed / collected | Posted invoice amount / allocated receipt amount, separately; credits and reversals explicitly netted |
| Retainage / deposits | Separate control accounts and schedules; never silently net against revenue |
| Cost-to-cost progress | Eligible incurred cost / eligible total estimated cost only for approved qualifying policy; exclusions and estimate revisions tracked |
| Under/overbilling | Management comparison of earned revenue and billings; formal presentation follows policy |
| Cash exposure | Defined forecast payments less forecast receipts over selected horizon; show timing and scenario assumptions |

## UX acceptance

Desktop navigation: Overview, Jobs, Sales, Purchasing, Bills, Invoices, Banking, Workforce, Reports, Close, Settings. Job tabs: Overview, Budget, Costs, Commitments, Contract Changes, Insurance, Billing, Payments, Documents, Production, Audit History. Mobile foregrounds assigned work, offline queue, quantities, photos, and receipts; English/Spanish is proposed.

Prototype review scenarios: invoice submission/approval; profitability drill-down; partial PO receipt; existing-receipt bank matching; supplement collection barrier; close checklist and lock. Every production form needs keyboard/focus support, accessible tables, preserved input on recoverable error, empty/loading/error states, validation beside fields, offline and sync status, conflict resolution and permission denial. A clickable prototype is not accounting acceptance.

## Delivery gates, staffing and cost model

| Phase | Team/dependencies | Release gate |
|---|---|---|
| 0 discovery/proof | Product/design, controller, operations lead, technical lead; sanitized samples, build/buy demonstrations | Owners sign assumptions, policy, numerical fixtures, fit-gap and chosen implementation path |
| 1 foundation | Backend 2, frontend 1–2, QA 1, product/design 1, fractional controller/security/ops; estimates after discovery | Posting/rollback/idempotency/concurrency/isolation/reversal/control reports pass |
| 2 roofing pilot | Foundation team + integration engineer + implementation/training; one branch sponsor | Real pilot jobs trace estimate → cash → close with signed reconciliation |
| 3 enterprise | Additional construction accountant and integration/QA capacity; commercial pilot | Multi-entity close, retainage, complex contract and elimination accepted |
| 4 commercialization | Security/ops, customer success/support, localization expertise; funded service model | Restore/DR/pen test/load/migration drills and on-call ownership meet targets |

Staffing numbers are a planning scenario, not a quote or schedule. Estimate work packages with three-point effort, dependency graph, available capacity and explicit contingency after discovery. Monthly people cost = sum(FTE × fully loaded monthly rate). Platform cost = compute + database/storage/backups + observability + IdP + bank feeds + payment fees + OCR/AI + e-sign + connector plans. Annual cost adds audits, insurance, training, support, regulatory maintenance and exit/export rehearsal. Obtain actual rates, usage and provider quotes before budgets are committed.

Targets: 100 entities, 500 branches, 10,000 named / 1,000 concurrent users, 1 million jobs and 100 million retained journal lines; 50 sustained posting commands/sec at specified line counts; p95 reads <2 sec/posting <3 sec; 99.9% initial availability, RPO 15 minutes/RTO 4 hours. None is measured or advertised as current capacity. See OPERATIONS.md for the required workload and recovery proof.
