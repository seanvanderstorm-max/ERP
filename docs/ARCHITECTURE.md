# Architecture decisions

Status: accepted for demonstration; proposed for production pending Phase 0 approval. Date: 2026-10-15.

Related specifications: [domain model, policy register and posting rules](DOMAIN-MODEL.md), [command API and integration contracts](API-CONTRACTS.md), and [proposed PostgreSQL foundation](../db/001_financial_foundation.sql). See the [delivery index](README.md) for the complete set.

## Build/buy evaluation

Scores are engineering estimates (1 weak to 5 strong), not vendor capability test results. Weighted result = sum(weight × score / 5); uncertainty is substantial until vendors run the same financial scenarios.

| Criterion | Weight | ERPNext extension | Odoo 19 Enterprise extension | Original core |
|---|---:|---:|---:|---:|
| Foundational functional coverage | 20 | 4 | 4 | 1 |
| Roofing fit and product control | 15 | 3 | 3 | 5 |
| License / commercialization fit | 10 | 3 | 2 | 5 |
| Durable extensions / upgrades | 10 | 3 | 3 | 4 |
| Migration / interoperability | 10 | 3 | 3 | 3 |
| Financial test burden | 15 | 3 | 3 | 1 |
| Operating / ownership cost | 10 | 3 | 2 | 2 |
| Team expertise / hiring | 5 | 2 | 2 | 3 |
| Export / exit options | 5 | 4 | 3 | 5 |
| **Weighted hypothesis / 100** | **100** | **64** | **59** | **58** |

ERPNext is the leading production evaluation candidate under these assumptions. Its public GPL-3.0 repository and general-ledger documentation provide inspectable accounting foundations, but roofing, SaaS isolation, upgrade durability, and accounting correctness require demonstration. [Version-15 license](https://github.com/frappe/erpnext/blob/version-15/license.txt), [general ledger documentation](https://docs.frappe.io/erpnext/general-ledger).

Evaluate Odoo 19 Enterprise with Accounting, Sales, Purchase, Inventory, Project, Timesheets and the US localization as the explicit candidate module set. Exact licensing/availability and construction add-ons remain validation items. Community 19 uses LGPLv3; Enterprise has a separate license. No assumption is made that the Community edition includes every marketed accounting capability. [Official licenses](https://www.odoo.com/documentation/19.0/th/legal/licenses.html), [accounting setup](https://www.odoo.com/documentation/19.0/applications/finance/accounting/get_started.html).

The original React/JavaScript implementation is selected for an independent, executable vertical-slice specification. It does not settle the production build/buy decision. Avoid a demo-driven commitment to replacing a mature ledger. Use the same invariants, contracts and fixtures to evaluate either platform extension or an original core.

## ADR-001: demonstration stack

Use React + JavaScript ES modules + Vite for an accessible browser prototype and deterministic pure JavaScript accounting routines. Host static assets on Netlify. Integer minor units provide exact USD fixture calculations; no binary floating-point money. Pin dependencies with a lockfile. Synthetic state in the browser is isolated to that browser, easily reset and not an authoritative ledger. An anonymous demo must not accept real financial records. TypeScript is the proposed production implementation language, not a claim about this demo's file types.

## ADR-002: proposed production modular monolith

Use TypeScript on a supported Node LTS, Fastify command API, PostgreSQL 17+ with NUMERIC/ACID, private object storage, OIDC identity provider, durable queue, and transactional outbox. This is a proposed stack, not a deployed service. Shared language allows reuse of validated schemas and pure calculation rules; PostgreSQL supplies exact decimals, locking, constraints and row-level security. Dedicated posting services own money and dimensions; modules communicate through commands/events, not direct writes to each other's tables.

Modules: identity/administration; contracts/estimating; job costing; procurement/inventory; AP; AR/cash; ledger/periods; workforce/provider reconciliation; treasury; reporting; integration adapters. Start one deployable API and one DB, with workers as separate process roles. Split services only after measured contention or independent team ownership justifies the transaction/operational cost.

## ADR-003: financial transaction boundary

Authenticate actor → derive tenant/entity grant server-side → validate command schema → acquire idempotency row → lock source + period + affected open items in stable order → compare expected revision → validate approvals bind payload/revision → build journal from approved rule → validate balanced functional currency and dimensions → write source/subledger/journal/audit/outbox in one DB transaction → commit → return stable receipt. Any exception rolls back all changes. Publish outbox asynchronously with at-least-once delivery and idempotent consumers. Never send payment-provider requests inside a retried SQL transaction: persist intent first and use provider idempotency keys in a worker.

Period close locks the same period rows as posting, preventing a race between close and post. Concurrent allocations lock both receipt/deposit and invoice; uniqueness plus bounded remaining amounts prevent over-application. Restrict direct control-account entries. A DB owner or superuser is not the application runtime role.

## ADR-004: isolation and immutable records

Tenant/entity columns appear on every financial FK, including journal dimensions and source identity. Use composite foreign keys plus forced RLS; derive session context from verified authorization in transaction-local settings, never a client-supplied header alone. App roles cannot bypass RLS. Support access has an approved scope, expiry and audit event. Master data can be disabled; posted journal, allocations, source versions, policy versions and evidence hashes remain immutable. Reversals are new entries in an open period with reason, actor and original-entry reference.

## ADR-005: reporting and money

Production amounts are decimal strings on APIs, NUMERIC(24,6) for transaction values, currency-specific quantization for posted functional amounts; exchange rates NUMERIC(24,12). Store transaction, functional, and reporting currencies/rate source/date separately. Keep explicit rounding lines. Reports read posted GL and reconciled subledgers at a cutoff + policy version. Cached projections can be rebuilt and never replace the source of accounting truth. The USD demo uses safe integer cents and does not claim a general FX engine.

## ADR-006: REA integration

REA is a local developer investigation tool invoked through its real CLI or MCP. It inspects owned/synthetic code, records evidence and helps compare behavior. It is not an accounting provider or hosted API. Include generated provenance in the app; never expose shell execution or local debug endpoints through the public website. See REA-INTEGRATION.md and tools/rea.

## ADR-007: integrations and authority

One ledger is authoritative per legal entity and accounting period. During a transition, Roof calculations are explicitly shadow results. Integrations maintain stable external ID mappings and reconcile authoritative totals. Bidirectional updates to financial ledgers are prohibited unless a field-level ownership contract and tested conflict rules explicitly permit them. Credentials live in managed secrets, never frontend source, logs or exported evidence.

## Open technical decisions

Managed PostgreSQL and private storage vendor; IdP/SAML/SCIM plan; worker hosting; OCR/payroll/bank/payment providers; data residency; retention/legal hold; multi-book and consolidation design; commercial ERP extension selection; localized tax and labor validation. None should be inferred from the choice to host a public prototype on Netlify.
