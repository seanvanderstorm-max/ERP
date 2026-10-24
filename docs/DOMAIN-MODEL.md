# Domain model and persistence contract

The production model below is a design. `db/001_financial_foundation.sql` is an unprovisioned PostgreSQL starter migration for its core only, not a complete enterprise schema or an isolation certification. The executable browser demonstration implements a subset with synthetic records.

## Shared conventions

Every financial aggregate has `tenant_id`, `entity_id`, UUID `id`, revision, created/updated timestamps and actor IDs. Financial foreign keys include `(tenant_id, entity_id, id)` so a valid object from another entity cannot be attached accidentally. Branch/job dimensions must belong to the same entity; parent-child job dimensions preserve their complete hierarchy. Tenant-wide master identities require explicit entity relationships before financial use.

Monetary API values are decimal strings. Proposed persisted transaction amounts: NUMERIC(24,6); functional amounts quantized to currency precision, USD 2; rates NUMERIC(24,12); physical quantities NUMERIC(20,6). A posted line has one positive debit or positive credit, never both; functional amounts cannot be zero. Document date, accounting date, service start/end, due date and timestamp are separate. Each currency has versioned precision and rounding rules. FX preserves original transaction value, functional value, rate, source and date. Soft deletion (`disabled_at`) applies to masters only, never posted financial/evidence history.

## Entity relationships and lifecycle

| Aggregate | Relationships / required facts | States / uniqueness |
|---|---|---|
| Tenant | 1:N LegalEntity and User membership | provisioning → active → suspended → export/deletion workflow; unique slug |
| LegalEntity | N:1 Tenant; 1:N Branch/AccountingPeriod; functional currency, country, fiscal calendar | active/inactive; unique tenant legal code |
| Branch | N:1 LegalEntity; 1:N Job | active/inactive; unique entity branch code |
| User / Role / Permission | User M:N roles through scope grants; permission = document/action/sensitive-field | invited/active/disabled; grants have expiry, entity/branch/job scope; IdP subject unique |
| Customer | 1:N Property; M:N Job billing relationships; debtor is separate from payer | active/inactive; external ID mapping unique per connection |
| Property | N:1 owner customer (ownership history versioned); 1:N Job | address/geolocation plus building evidence; no address-only identity |
| Job / RoofSection | Job N:1 Branch/Property; 1:N roof sections, phases, contract lines, budgets | lead/contracted/production/completed/financially-closed/warranty; unique entity job number |
| EstimateVersion | N:1 Job; 1:N priced assembly/quantity lines | draft/submitted/approved/superseded; unique job version; immutable accepted version |
| Contract / ChangeOrder | Job 1:N contracts if separately enforceable; contract 1:N changes | draft/signed/active/completed/terminated; change proposed/submitted/approved/rejected; approval doesn't imply revenue |
| InsuranceClaim / Supplement | Claim N:1 Job; 1:N supplements; carrier/policyholder/adjuster linked independently | claim open/endorsing/settled; supplement preparing/submitted/revised/approved/denied; RCV/ACV/depreciation/deductible distinct |
| BudgetVersion | N:1 Job; lines keyed section/phase/cost-code/cost-type | original frozen / approved revision / forecast; unique job version and purpose |
| CostCode / CostType | Entity COA mapping effective dated; cost types separately coded | active/inactive; unique entity code; materials/labor/burden/subs/equipment/permits/disposal/freight/commissions/warranty/overhead |
| Vendor / Subcontract | Vendor 1:N subcontracts and bills; subcontract N:1 job | vendor pending/verified/blocked; independent bank-instruction version approval; subcontract draft/approved/closed |
| PurchaseOrder / Receipt | PO 1:N lines; line 1:N partial receipts/returns and bill matches | draft/approved/partial/received/closed/cancelled; received quantities bounded by approved tolerance |
| InventoryMovement | SKU/location/lot/quantity/value, linked receipt or consumption | draft/posted/reversed; transfer has paired origin/destination; unique source movement key |
| Bill | Vendor + currency + invoice number/date + line coding + receipt matches | draft/submitted/approved/posted/partially-paid/paid/reversed; duplicate fingerprint and entity/vendor/invoice reference |
| Invoice | Contract + debtor + line schedule/service period + due date | draft/submitted/approved/posted/disputed/partly-paid/paid/credited; dispute is orthogonal to accounting state |
| RetainageSchedule | N:1 invoice/subcontract; released amount and release evidence | held/eligible/approved/released; retained vs collectible amounts sum to gross |
| Deposit | Customer/job/receipt + remaining unapplied liability | received/partly-applied/applied/refunded; balance derives from immutable movements |
| Payment / PaymentAllocation | Payment has payer, rail, provider external ID; M:N invoices via allocations | proposed/approved/requested/pending/settled/failed/void/returned; unique provider ID and command key; sum allocations ≤ available amount |
| BankTransaction / Reconciliation | Bank external ID, amount/value date; match M:N settled financial records | imported/matched/exception/reconciled; bank/account/external-ID unique; reconciliation draft/reviewed/locked |
| Employee / Crew / TimeEntry | Employee M:N Crew effective dates; time allocated job/code | time draft/submitted/approved/exported/corrected; compensation fields private; no worker-classification inference |
| PayrollBatch / Commission | Payroll provider ID + approved allocations + clearing totals; commission policy/version | imported/validated/posted/reconciled; commission proposed/approved/earned/paid/clawed-back |
| Asset | Entity owner; acquisition source, class, dates, basis, schedules | construction-in-progress/in-service/impaired/disposed; schedule changes reviewed |
| JournalEntry / JournalLine | Entry 1:N lines, source identity, period, policy, actor, reversal reference | draft/submitted/approved/posted; posted history immutable; source-version + rule unique |
| AccountingPeriod / CurrencyRate | Entity period start/end; rate currency pair/source/time | open/soft-closed/hard-closed; controlled reopen event; no overlapping periods per book |
| Approval | Aggregate type/id/revision/payload hash, approver authority | requested/approved/rejected/expired; cannot approve changed payload |
| Attachment | Owner aggregate, object key, content hash, classification, malware state | quarantined/scanned/available/retention-hold; short-lived authorized download |
| AuditEvent | Actor authority, request/trace, timestamp, event, before/after draft hash | append-only; external immutable store proposed; never raw secrets |
| IntegrationConnection / ExternalIDMapping | Tenant/entity/provider/scopes/secret reference; internal ↔ external keys | pending/connected/degraded/revoked; unique connection/object/external-ID |
| OutboxEvent | Aggregate version, event type, ordered sequence, payload hash, timestamp | pending/leased/delivered/dead-letter; unique event ID; consumers dedupe |

## Posting rule catalog

### Accounting policy decision register

The controller owns these decisions with CPA review where appropriate. Only P01–P04 are assumptions for the synthetic USD completion fixture; no tax or jurisdiction outcome is inferred for a real customer.

| Policy | Working assumption / open choice | Required approval/evidence |
|---|---|---|
| P01 Recognition | Fixture recognizes at accepted completion; contract signing and change approval alone create no revenue | Contract facts, acceptance evidence and versioned recognition policy |
| P02 Direct job materials | Fixture expenses installed direct-to-job purchases; stock receipt remains inventory until consumption | Costing policy, receipt/installation evidence and item disposition |
| P03 Labor/burden | Fixture uses one fully burdened labor expense against payroll clearing | Provider reconciliation owns detailed tax/liability results |
| P04 Exclusions | Fixture excludes sales tax, retainage, FX and allocated overhead | Report visibly states exclusions |
| P05 Progress recognition | Cost-to-cost only for qualifying contracts with approved eligible cost/transaction-price definitions | CPA/controller approve exclusions, estimate changes, loss treatment and presentation |
| P06 Retainage | Distinct receivable/payable control and release evidence | Contract terms, enforceability and collection assessment |
| P07 Deposits/overpayments | Customer liability until earned/application/refund conditions; not automatic revenue | Contract/payment allocation policy and reconciliation |
| P08 Inventory | FIFO versus weighted-average selection, landed costs, rebate allocation, obsolescence and negative-stock policy open | Purchasing/controller; inventory-to-GL tests before rollout |
| P09 Sales/use tax | State/job/material/service treatment and provider undecided | Jurisdiction validation; versioned provider result; no hardcoded universal rate |
| P10 Fixed assets/prepaids/debt/leases | Capitalization threshold, useful life, amortization, interest allocation and lease module/integration undecided | Asset class/schedule approval and opening-balance reconciliation |
| P11 Commissions | Signed-contract, recognized-margin or collected-cash earning basis selectable; draws/splits/holdbacks/clawbacks explicit | Approved compensation policy, worker treatment and approval history |
| P12 FX/rounding | Functional USD first; future transaction/reporting currencies preserve rate source/date; explicit rounding lines | Currency precision table, rate hierarchy, realized/unrealized treatment |
| P13 Consolidation | Ownership and reporting books explicit; eliminate matched intercompany balances/transactions only in consolidation book | Group-controller sign-off; acquisition and minority-interest policies later |
| P14 Warranty/bad debt/losses | Review reserve, disputed receivable, write-off and anticipated contract losses separately | Accounting review and approved journal; forecast alert alone never posts |
| P15 Cash-basis and tax books | Separate validated transformation/adjustment book; no automatic equivalence to cash collections | Reproducible report policy and CPA sign-off |
| P16 Close/reopen | Soft close / hard close; ordinary commands cannot bypass locked periods | Explicit reopen scope, independent approval, reason and audit |

Rules are versioned and selected by effective accounting date and approved policy. All entries require tenant/entity/book, job for job costs, source document + version, accounting date, actor and idempotency receipt. Amounts below use the synthetic fixture policy, not universal recognition guidance.

| Rule | Trigger / preconditions | Debit | Credit |
|---|---|---|---|
| CONTRACT_SIGN / CHANGE_APPROVE | Authorized contract/change evidence | None | None |
| DEPOSIT_RECEIVE | Cleared receipt or defined clearing state | Cash / undeposited funds | Customer deposits |
| DIRECT_MATERIAL | Installed direct-to-job material accepted; no stock double count | Job material expense | AP |
| SUBCONTRACT_APPROVE | Approved work claim | Job subcontract expense | AP, split retainage if policy requires |
| PAYROLL_IMPORT | Approved provider total and allocation | Job labor/burden expense | Payroll clearing |
| COMPLETE_INVOICE | Accepted completion + policy allowing recognition | AR | Roofing revenue |
| BILL_BEFORE_EARNED | Policy determines invoice valid before performance | AR | Contract billing liability; recognition separate |
| DEPOSIT_APPLY | Available deposit; invoice open; same authorized debtor/entity | Customer deposits | AR |
| CASH_APPLY | Available receipt; invoice balance locked | Cash / payment clearing | AR |
| OVERPAY_RECEIVE | Receipt exceeds open amount | Cash | AR up to open amount; excess to customer credit liability |
| STOCK_RECEIVE | Accepted stock receipt | Inventory | GRNI |
| STOCK_BILL | Three-way match accepted | GRNI / approved variance | AP |
| STOCK_CONSUME | Approved job consumption and valuation | Job material expense | Inventory |
| SUPPLIER_RETURN | Approved return tied to receipt/valuation | AP or vendor credit receivable | Inventory / original job cost, based on disposition |
| CUSTOMER_CREDIT | Approved scope/price adjustment and recognition facts | Revenue / appropriate liability | AR / refund liability |
| RETAINAGE_SPLIT | Approved $100k billing with 10% held | Current AR $90k + retained AR $10k | Approved revenue or contract liability $100k |
| RETAINAGE_RELEASE | Authorized release; no new revenue | Current AR | Retained AR |
| RECONCILE_MATCH | Existing receipt/payment matched to bank line | None | None |
| REVERSAL | Open target period; reason; original posting link | Original credits | Original debits |
| INTERCOMPANY_ELIMINATION | Matched reciprocal balances; consolidation book | Intercompany payable | Intercompany receivable |

## Additional numerical fixture specifications

All are synthetic, no sales tax unless explicitly introduced. Their execution status belongs in the test report; this specification alone is not a passing test.

| Fixture | Assumption / events | Expected result |
|---|---|---|
| Retainage | Separate approved progress policy supports $100,000 earned billing, 10% retained; release $10k | Initially current AR $90k + retained $10k; release yields current AR $100k/retained zero; no second revenue |
| Insurance split | $30k enforceable customer contract earned at acceptance; carrier $25k + homeowner $5k | AR zero, cash $30k, revenue $30k; payer split never duplicates invoice |
| Partial purchase receipt | Order 100 stock units × $50; receive/match 40 units | Inventory/AP $2k, GRNI clears on bill, remaining commitment $3k; no job expense |
| Partial cash receipts (additional proposed case) | Earned invoice $12k; receipts $3k, $4k, $5k | AR $9k → $5k → $0; total cash $12k |
| Supplier return | Stock receipt/bill 10 units × $100; return 2 units before consumption | Inventory/AP net $800, quantity 8; no job expense |
| Overpayment | Earned invoice $1,000; receive $1,200 | AR zero; cash $1,200; customer-credit liability $200 |
| Credit memo | Earned invoice $1,000; authorized price reduction $100 | Net AR/revenue $900; credit references invoice; no cash movement |
| FX | EUR1,000 supplier bill at USD1.10; settlement at USD1.12 | AP functional $1,100; cash paid $1,120; realized loss $20, original EUR preserved |
| Closed-period reversal | $1,000 expense/AP in locked September; correction proposed in September then October | September rejected; authorized October reversal restores net zero with lineage; original unchanged |
| Elimination | A earns $10,000 intercompany service and due from B; B records expense and due to A | Entity books retain balances; consolidation eliminates reciprocal balances and intercompany revenue/expense; external cash unaffected |

## Data lifecycle and invariants

Soft-disable referenced masters, retain their identifiers and historical names/version snapshots. Posted source snapshots, journal lines, allocations and event IDs cannot be updated or deleted by ordinary roles. Financial corrections are linked economic events; deleting a draft is audited. Account rule changes are effective-dated. Attachments retain hash and ownership even when retention law requires content removal. Tenant deletion is a reviewed export/retention/legal-hold workflow, never blind cascading deletion of books.

A production migration must include every table's RLS policy, nonowner runtime grants, immutable-posting protections and concurrency tests. The starter SQL deliberately does not pretend to implement the entire catalog. External ID tombstones preserve deduplication after upstream deletion; no upstream tombstone silently deletes a posted event.
