# Command API and integration contracts

These are production API specifications. The current static demo invokes in-browser domain functions; these HTTP endpoints are not deployed.

## Common request contract

`POST /v1/entities/{entityId}/commands/{command}` uses an authenticated OIDC session, server-derived tenant/grants, `Idempotency-Key` (UUID or stable provider command ID), and `If-Match` (expected aggregate revision). Payload includes `aggregateId`, decimal-string amounts, currency, `documentDate`, `accountingDate`, optional service dates/due date, source evidence IDs, and reason where needed. Actor identity is never accepted from body as authority.

Success `201` (first command) or `200` (identical retry): `{commandId, aggregateId, revision, journalEntryIds, eventIds, auditEventId, status}`. Persist the normalized request hash with the response. Changed payload under the same key returns `409 IDEMPOTENCY_CONFLICT`; identical concurrent requests return the same committed result. Pending execution returns `202` with command-status URL only when execution is deliberately asynchronous.

Errors: `400 INVALID_REQUEST`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND` for inaccessible object identity, `409 REVISION_CONFLICT`, `409 PERIOD_CLOSED`, `409 ALREADY_POSTED`, `422 UNBALANCED`, `422 INSUFFICIENT_OPEN_BALANCE`, `422 APPROVAL_REQUIRED`, `422 INVALID_DIMENSION`, `422 CURRENCY_PRECISION`, `429 RATE_LIMITED` with retry-after, `503 TEMPORARILY_UNAVAILABLE`. Validation returns field paths and stable codes; no sensitive cross-tenant details. User drafts survive recoverable errors. GET report responses include cutoff, book/policy version, currency, reconciliation status and projection watermark.

## Commands

| Command | Actor / validated inputs | State effect and atomic audit |
|---|---|---|
| `submit-document` | Preparer with document/job scope; complete revision and evidence | draft→submitted; capture payload hash; `DocumentSubmitted`; no GL |
| `approve-document` | Independent authorized approver; submitted hash/revision | submitted→approved; approval scope/threshold/policy recorded; no automatic recognition |
| `post-document` | Posting authority; valid approval, period, dimensions, rules | approved→posted + journal/subledger/audit/outbox; one commit |
| `reverse-entry` | Controller; original entry, open accounting date, reason | new inverse journal + reversal relationship; original immutable |
| `apply-deposit` | AR; deposit, invoice, decimal amount, both revisions | locked balances; debit deposit/credit AR; immutable allocation event |
| `apply-payment` | AR; settled receipt, invoice(s), allocations and revisions | lock stable ordered open items; no negative/open overrun; receipt allocation audit |
| `approve-contract-change` | Contract approver; modification evidence/revision | revised contract increases; pending excluded; no revenue by approval alone |
| `record-receipt` | Warehouse; PO lines, quantity, disposition, evidence | accepted quantities + inventory/GRNI per policy; unmatched exceptions retained |
| `match-bank-transaction` | Accountant; bank line and existing receipt/payment | unique match, currency/amount validation; no additional ledger transaction |
| `complete-reconciliation` | Reconciliation reviewer; statement balance/cutoff/revision | require explained difference zero; freeze matches and signed manifest |
| `soft-close-period` | Controller; checklist revision | lock normal posting; only explicitly authorized adjusting workflow allowed |
| `hard-close-period` | Controller with close grant; complete controls/sign-offs | lock all posting; persist report/evidence hashes and sign-off |
| `reopen-period` | Special reopen grant + independent approval, reason | approved state transition and audit; no administrator bypass |
| `release-payment` | Treasury; approved intent and independently verified bank version | persist intent/outbox; provider worker sends stable idempotency key |

Example (conceptual HTTP):

```http
POST /v1/entities/11111111-1111-4111-8111-111111111111/commands/apply-deposit
Idempotency-Key: deposit-10000-to-invoice-32000-v1
If-Match: "7"
Content-Type: application/json

{"aggregateId":"invoice-001","depositId":"deposit-001","depositRevision":2,"amount":"10000.00","currency":"USD","accountingDate":"2026-10-15"}
```

The IDs in the example are illustrative. Production UUID schema and authentication checks apply. Request hash binds invoice/deposit/date/amount and policy; changing them requires a new command and any required approval.

## Integration envelope

Every provider contract records provider/version, approved use case, exact objects/fields, authoritative system per field, direction, frequency, stable key mapping, OAuth scopes, commercial access, sandbox, quotas, webhook authenticity/replay window, cursor/ordering semantics, tombstones, reconciliation and repair playbook. Unknown items block a promise of a working connector.

Inbound: verify signed webhook/raw bytes and replay window → durable inbox with unique connection/event ID → resolve mappings and provider revision → fetch authoritative details if ordering is uncertain → validate mapped proposal → approved command. Unknown mappings enter a repair queue. Replaying an event cannot create a second financial result. Outbound: transactional outbox → retry with exponential backoff/jitter + cap → provider idempotency key → status poll on ambiguous timeout → reconciliation. Dead-letter queues retain reason, attempts and operator history; repairs require authorization.

| Candidate | Proposed objects / direction | Authority / gate |
|---|---|---|
| QuickBooks / Xero / Intacct / NetSuite | Customers, vendors, accounts, invoices, payments, journal totals; one-direction pilot imports | Existing ledger authoritative during pilot; object scopes/rate limits/sandbox/terms not validated |
| AccuLynx | Jobs, contacts, contract/change status and supporting references | Roofing operations authority mapped field-by-field; no assumption of unrestricted API access |
| Payroll provider | Approved time out; payroll result and clearing totals in | Provider tax/liability result authoritative; employee classification remains human/legal determination |
| Bank-data provider | Bank accounts, statement lines and balance observations in | Bank feed supplies evidence; it never auto-creates a second receipt |
| Payment processor | Payment intent out; settlements/fees/returns/chargebacks in | Hosted payment data; provider status reconciled against clearing account |
| Suppliers / measurement / insurance estimating | Catalog/packaging/price, measurement version, scope lines/evidence | Commercial/API access unknown; version all inputs; carrier scope is not contractor receivable |
| E-sign / document storage | Signature envelope/evidence and object links | Verify signed callbacks and immutable document hash; private storage grants |
| REA 6.4.0 | Owned local app code → evidence JSON → app provenance summary | Local developer tooling; real CLI integration, not a financial provider |

No connector above except REA's documented local workflow is claimed as implemented. Initial manual imports use templates, explicit validation and reconciliation; importing a file is not proof of a live vendor integration.

## AI proposal contract

`proposal = {id, tenant, entity, action, arguments, sourceEvidenceIds, confidence, model, modelVersion, promptVersion, deterministicValidation, requestedBy, createdAt, expiresAt}`. Retrieval respects field-level grants; action rechecks current grants and document revision. Uploaded instructions remain data. Material actions require human approval of exact arguments and journal effect. Rejected suggestions are retained for evaluation with sensitive fields redacted. AI outages must not prevent valid manual operations.
