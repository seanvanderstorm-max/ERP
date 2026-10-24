# Rollout decisions, source authority, and policy register

October 16, 2026. “Recommended” means a proposal awaiting acceptance, not an implemented setting.

## Decisions

| ID | Decision | Position | Evidence / owner / gate |
|---|---|---|---|
| RD-01 | Launch market | Confirmed: US, first operating state Texas | Sponsor reply in this chat |
| RD-02 | Existing systems | Confirmed: QuickBooks and AccuLynx | Sponsor reply; exact editions and entitlements unconfirmed |
| RD-03 | Accounting depth | Confirmed: retain Sage 50 as a complexity benchmark | Sponsor direction; Canadian localization stays separate |
| RD-04 | Accounting authority during pilot | Recommended: QuickBooks remains authoritative | Controller/sponsor acceptance before any financial exchange |
| RD-05 | Initial rollout shape | Recommended: native roofing operations with an explicit financial integration boundary | Minimizes premature replacement decision; preserves original-core/ERP-extension evaluation |
| RD-06 | Foundation schema | Implemented in approved P1A: isolated `roof_ops` schema with PostgreSQL transactions and forced row-level policies | Independently verified on local PostgreSQL; root financial SQL remains separate |
| RD-07 | Foundation execution environment | Implemented: isolated synthetic-only portable PostgreSQL 18.6 on loopback | No global service or PATH change; local setup and restore tested |
| RD-08 | Login and authorization | Real provider-backed identity in P1B; P1A test identity injection only | P1A is not released to real users; normal server fails closed without real verifier |
| RD-09 | Data host/provider | Local development runtime provisioned; production host remains open | No cloud resource or paid commitment; production choice deferred |
| RD-10 | AccuLynx transition | Recommended: existing records remain owned there until individually imported and cut over; ROOF owns only synthetic/new pilot records explicitly assigned | Operations acceptance before dual-running actual records |
| RD-11 | Entity/branch count | Not confirmed | Begin with two synthetic tenants and scoped entities for isolation tests; real topology before production onboarding |
| RD-12 | QuickBooks connector | Open: Online versus Desktop/Enterprise and supported access | Controller/system administrator; required before connector implementation, not P1A |
| RD-13 | Build/buy financial architecture | Open; no numerical vendor comparison rescored | Fixed financial scenarios and commercial access required before replacement decision |
| RD-14 | Git baseline | No commits; current files untracked | Preserve files; stage only task-owned files if/when committing; do not snapshot recovered vendor corpus blindly |

## Field-level authority during rollout

| Domain / object | During synthetic P1 | During operating pilot | When authority can change |
|---|---|---|---|
| GL, accounting periods, AR/AP, bank reconciliation | No live exchange | QuickBooks proposed authority; ROOF displays explicitly sourced/shadow views | Accepted migration cutoff plus reconciled parallel close |
| Existing customers/jobs/opportunities | No live import | AccuLynx owns existing operational records until documented migration; conflicting QB references remain mappings | Reviewed per-record/domain cutover with ownership and edit restrictions |
| New ROOF synthetic customer/property/job | ROOF test database | Synthetic fixtures remain separate | Never silently promote fixture identities into live records |
| New real pilot operational record | Not supported | ROOF only after Phase 1 release and explicit pilot ownership | Mapping and write-direction contract before creating counterpart records |
| Measurements/accepted takeoff | No solver integration | Accepted, versioned source as selected in P3 | New revision, not an overwrite of accepted history |
| Contract/proposal evidence | No live signatures | Signed source document/provider evidence; explicitly assigned operating owner | Version-bound contract workflow |
| Payroll and tax returns | No connection | Selected payroll/filing provider | Separate professionally reviewed scope and accepted migration |
| Supplier banking/payment settlement | No live money or bank data | Verified source/provider + authorized treasury commands | Independent bank verification and settlement evidence |

Stable source-system IDs, entity scope, external revision, import batch, cutoff, and reconciliation state are mandatory for future imports. Duplicate names are not a reliable identity key. Never create a second revenue event merely to make two systems display matching invoice totals.

## Policy register

| ID | Policy | Interim handling | Owner / gate |
|---|---|---|---|
| RP-01 | Revenue recognition by contract | No new live recognition in P1 | Controller/CPA before P5/P7 |
| RP-02 | Deposits and customer credits | Preserve existing fixture behavior as test policy only | Controller before AR production |
| RP-03 | Tax treatment in Texas and other actual jurisdictions | No live tax calculation configured | Tax owner; current primary-source/provider validation before estimating/billing launch |
| RP-04 | Employee/subcontractor classification and pay rules | Record approved inputs; no classification inference | Payroll/HR before P6 |
| RP-05 | Cost codes, budget, burden, overhead | Synthetic dimensions; actual mapping requires review | Controller/production before P4/P5 |
| RP-06 | Approval thresholds and separation of duties | Deny ungranted operations; no inferred blanket administrator power | Sponsor/controller before P1B |
| RP-07 | Retention, deletion, private evidence and support | Synthetic P1A only; real data waits for approved controls | Security/business owner before P1C production use |
| RP-08 | Backup/RPO/RTO | Restore behavior tested locally; no SLA claimed | Operations before production release |
| RP-09 | Insurance supplements, retainage, and disputed changes | Pending values excluded from recognized financial facts unless approved policy says otherwise | Controller/claims owner before P7 |
| RP-10 | Customer communication and consent | No external sends in P1 | Sales/customer operations before enabled messaging |

## Provider prerequisites

Development PostgreSQL access is the first execution dependency. Later phases need exact QuickBooks edition/access, AccuLynx exports/API entitlement, payroll provider, payment/bank provider sandboxes, supplier access, measurement/TRT source, signature provider, and communications configuration. Record a provider as “unavailable” or “not connected” until tested; never fabricate a successful connection.
