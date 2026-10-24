# Phase 0 — observed baseline and Texas pilot charter

October 16, 2026. Status: technical discovery recorded; business and architecture sign-off open.

## Sponsor-confirmed facts

The launch market is the US. The first company's operating state is Texas. Existing software is QuickBooks and AccuLynx. Sage 50 remains a major benchmark for financial depth. The sponsor requests a phased rollout using the master specification and both companion documents together.

The user has not specified QuickBooks Online versus Desktop/Enterprise, AccuLynx plan/API entitlements, number of legal entities/branches, accounting basis, payroll provider, contract types, staffing, exact source data, or transaction volume. Demo names, Illinois addresses, and fixture totals are synthetic and must not be treated as this Texas company's records.

## Attachment reconciliation

All three supplied pasted files were read and compared to their matching report files. The normalized contents match:

- [Master specification](../../reports/ROOF-ERP-MASTER-BUILD-PROMPT-V2.md): 95,290 decoded characters.
- [Phase execution prompts](../../reports/ROOF-ERP-PHASE-EXECUTION-PROMPTS.md): 17,292 decoded characters.
- [Research/source assessment](../../reports/ROOF-ERP-RESEARCH-AND-SOURCE-ASSESSMENT.md): 16,108 decoded characters.

Use the existing report copies as the canonical repository versions. Retain the attachments as supplied evidence. No conflicting attachment changes need incorporation.

## Fresh executable baseline

| Check | Observed result | Meaning and limit |
|---|---|---|
| Root `npm test` | 22 passed, zero failed | Current pure accounting/fixture behavior passes; does not prove database isolation |
| Calculation backend `npm test` in sandbox | 23 passed; HTTP case failed with `EACCES` on loopback | Environment prevented a local client connection; no application correction inferred |
| Calculation backend, rerun with permitted loopback access | 24 passed, zero failed | Local computation and HTTP behavior pass under that test environment |
| Root production build | See recorded final verification result | Build checks static packaging, not production service readiness |
| Git history | Current `master` has no commits; existing project files are untracked | No historical commit baseline; never stage the entire artifacts tree blindly |
| Database runtime discovery | `docker` and `psql` not found on PATH; standard PostgreSQL folder absent | No usable database runtime established; alternative paths/remote instances not exhaustively searched |
| Windows service discovery | Access to Service Control Manager denied | Installed service inventory remains unconfirmed; absence of PostgreSQL service not asserted |

The machine-readable [baseline evidence](baseline-verification.json) records commands, environments, and exclusions. Product code was not edited during this initiation.

## Current-state architecture

```mermaid
flowchart LR
  U[Sample browser] --> UI[React/Vite demo]
  UI --> LS[Local browser commands and drafts]
  UI --> L[Deterministic USD fixture engine]
  DEV[Local development client] --> CALC[Loopback calculation backend]
  CALC --> PRIM[Bounded estimating primitives]
  SQL[Proposed SQL file] -. not deployed .-> PG[Future PostgreSQL service]
  QB[Company QuickBooks] -. no connection established .-> FUT[Future integration boundary]
  ACC[Company AccuLynx] -. no connection established .-> FUT
  RESEARCH[Vendor research and recovered evidence] -. requirements only .-> SPEC[Master specification]
```

Authentication, durable shared operational records, real server grants, private evidence storage, production provider connections, and tested database recovery are not established by this baseline. Existing application files support a sample financial story; menu entries do not establish finished modules.

## Pilot outcome

First technical milestone: an isolated development database persists one Texas synthetic customer/property/job with server-verified scope boundaries, durable audit, and repeatable export/restore checks. Production login, private attachments, and protected UI are separate Phase 1 increments before any pilot with real customer data.

First operating milestone after Phase 1: a small selected team completes a representative lead → inspection → estimate → accepted contract → budget workflow while QuickBooks remains the accounting system of record and AccuLynx ownership is explicitly agreed per migrated record. No operational transition should create two independently edited authoritative copies.

First financial milestone later: a representative job reconciles source documents, cost, invoice, collection, bank, and close against QuickBooks. Native ROOF books are an evaluated option, not a presumed replacement. Any accounting cutover requires a separate accepted authority/cutoff decision.

## Success measures and baseline collection

| Measure | Baseline source | Owner | Initial gate |
|---|---|---|---|
| Estimate turnaround | Sample recent AccuLynx opportunities and estimator log | Estimating lead | Record sample size, median, upper percentile, workload and manual review |
| Missing/unassigned job costs | QuickBooks job reports and reconciliation worksheet | Controller | Define population and explain omissions |
| Completion-to-invoice delay | Completion evidence and issued invoice dates | AR/production | Keep operational and accounting dates separate |
| Collections | AR aging and actual settled receipts | AR lead | Distinguish carrier, homeowner, mortgage hold and dispute |
| Close duration/control variance | Recent close checklist and signed reconciliations | Controller | Zero unexplained variance for accepted pilot control totals |
| Field capture | Foreman task observation and submission timestamps | Production manager | Establish actual connectivity/device conditions before an SLA |
| Foundation integrity | API/database tests in development | Engineering | No cross-scope access; restart preserves accepted records |

All business metric baselines are currently unmeasured. Do not insert invented targets or claim improvements until observations exist. Read-only exports from company systems require access to the intended account and agreed data scope.

## Source-family dispositions

| Source family | Disposition for this slice | Follow-up |
|---|---|---|
| ROOF React/ledger fixture | Reuse behavior as regression evidence; preserve existing demo | Server workflow and UI connection in later slices |
| Existing financial SQL | Reference only; unexecuted and lacks full operational model | New isolated operational schema; validate actual DB before promotion |
| Sage GL/AP/AR/payment/receipt/project allocation | Relevant financial specification evidence | Module-level independent fixtures before P5 |
| Sage Canadian payroll/tax | Country-specific evidence; excluded from US rule adoption | Validate US provider/policy independently in P6 |
| Sage inventory/recurrence/bank structures | Relevant later accounting depth | Detailed dispositions during corresponding phase |
| QuickBooks extracted MSI/recovery | Partial technical evidence | Actual edition/access discovery before migration/connector |
| AccuLynx vendor workflow evidence | Existing operating-system baseline | Actual company export/ownership mapping before moving records |
| Roofr/RoofSnap | Relevant workflow/versioning references | P2/P3 original implementation |
| Roof Wizard/Arrow/TRT | Relevant estimating evidence; excluded from P1A runtime | P3 supported-domain and current TRT repository assessment |
| Third-party/vendor dependencies and generated methods | Not individual feature requirements | Preserve provenance; avoid feature-count inflation |

The existing 2,732-row Sage checklist remains pending individual review. This family-level disposition is not a claim that every row or recovered function has been examined.

## Phase 0 exit and remaining actions

Technical baseline and supplied-document reconciliation are complete. Phase 0 remains open until the sponsor/controller/operations confirm the pilot team/entity boundary; the first-slice design/plan is accepted; the database environment is available; ledger authority and initial AccuLynx ownership are accepted; and relevant policy/metric owners are assigned. Connector-specific unknowns can be deferred to their phase without blocking independent platform work.
