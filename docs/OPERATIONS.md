# Security, recovery, migration and verification plan

Status: production acceptance plan, not deployed controls. The Netlify site is a synthetic demonstration. Authentication, durable shared accounting storage, provider payments, security certification, restore guarantees and the workload targets below are not established by that site.

## Security design and release gates

| Area | Required control | Verification / owner |
|---|---|---|
| Identity | OIDC SSO, MFA, session expiry; SCIM/deprovisioning when selected IdP supports it | Disabled/expired session test; security lead |
| Authorization | Tenant/entity/branch/job/action/field grants; server and storage checks | Negative access tests on API, export, analytics, attachments and payroll; QA/security |
| Separation of duties | Submitter cannot approve own material action; bank verifier separate from payment releaser | Role escalation and collusion-path review; controller |
| Support | Expiring, approved, scoped grant and reason; break-glass audited and notified | Expiry, renewal, postincident review; operations |
| Data | TLS; managed encrypted DB/backups/storage; managed secrets, rotation; no credentials in browser | Configuration review, rotation drill; operations |
| Attachments | Private object keys, short-lived access, content-type validation, size limits, quarantine and malware scan | Unauthorized link, polyglot and oversized-file test; security |
| AI | Permission filtering before retrieval/action; document text remains data; deterministic calculation | Prompt-injection corpus, tenant canaries, confidence/false-positive tracking; QA |
| Audit | Append-only events with actor/authority/source/version; periodic hash anchoring in immutable storage | Tamper test and traceable export; security/controller |
| Dependencies | Lockfile, SBOM, vulnerability triage, secret scanning and approved upgrades | CI inventory, change review, remediation SLA; engineering |
| Payments | Provider-hosted collection; bank instruction verification; idempotent intent and settlement reconciliation | Provider sandbox timeout/replay/return tests; treasury |
| Abuse | Per-tenant and per-command rate limits, bounded report/import sizes, queue quotas | Noisy-neighbor and resource exhaustion tests; operations |

No SOC 2 or universal legal compliance claim is made. Retention, legal hold, customer data agreements, state-specific tax/payroll/lien obligations and incident-notification requirements require actual policies and competent review for each operating jurisdiction.

## Recovery and incident runbook

Proposed initial availability 99.9%, RPO 15 minutes, RTO 4 hours. Enable managed continuous transaction-log archiving, daily full backups, encrypted geographically separate copies and versioned object retention. Confirm actual provider retention/RPO/RTO through configuration and restore drills. Protect backups from the primary workload's credentials.

Quarterly restore drill: select a random signed ledger cutoff → restore DB and attachment manifest into isolated environment → recover log chain to selected timestamp → reconcile trial balance, AR/AP, deposits, bank, inventory and job totals → compare evidence hashes → time recovery → document losses and gaps. Rebuild outbox/projections without resending committed payment requests. Failed drills block a stronger reliability promise.

Incident sequence: detect/triage → name incident commander and finance owner → stop affected financial commands/provider sends → preserve logs and evidence → identify last valid cutoff → recover/rollback compatible version → reconcile before reopening posting → notify affected users through approved channel → retrospective and assigned fixes. Backward-compatible DB migrations precede app changes; destructive migration requires a tested forward-repair/restore plan. Rotation covers API credentials, encryption keys and webhook secrets with overlap where supported.

Retention/export/deletion: export permission-filtered masters, source versions, journals, allocations, evidence manifests and mappings in documented formats; validate export totals/hashes. Legal holds override scheduled deletion. Delete according to contract/jurisdiction policy after approval and maintain required audit of deletion. Never promise that disabling a user removes required financial evidence.

## Migration plan and cutover checklist

1. Inventory source systems, authoritative ledger per entity/period, volumes, accounts, customers/vendors, properties/jobs, open AR/AP, retainage, deposits, bank, inventory, assets, payroll clearing, external IDs and attachments.
2. Choose full history versus opening balances + open documents + read-only archive. Record cutoff, timezone, functional currency and chart mapping. Mark each historical/open-document import as either balance-bearing or supporting detail so opening balances cannot be posted twice.
3. Export immutable source snapshots; hash inputs. Map IDs and dimensions, effective dates, currency precision, debtor versus payer, cost types and account control ownership. Resolve duplicate master candidates with human review.
4. Stage in reversible import tables; validate required fields, cross-entity links, debits/credits, unknown currencies and references. Produce row-level error CSV; correct/re-run with stable batch and row keys. Import restart must skip committed rows safely.
5. Dry run twice from clean state. Reconcile trial balance by account/entity, AR/AP aging by document, retainage/deposits, bank statements, inventory quantity/value, asset basis and job costs. Require zero unexplained difference; do not hide residuals in a balancing suspense line.
6. Pilot one entity/branch and agree a parallel-close duration and fallback ledger. Train role-based workflows with synthetic data; document owner for every exception.
7. Rehearse rollback: stop commands, export incremental changes, restore prior system boundary, reconcile reverse mapping and provider states. Never replay payment requests blindly.
8. Cut over after controller/operations sign-off, source freeze and final delta reconciliation. Keep the old read-only archive and reconciliation certificate. Expand only after pilot gate.

Suggested import columns: `batch_id,row_id,external_system,external_id,tenant_code,entity_code,branch_code,job_number,source_type,source_number,document_date,accounting_date,due_date,currency,amount,debit_account,credit_account,policy_version,balance_bearing,attachment_hash`. Separate line/allocation and master templates are required before real imports. These are proposed schemas; no real customer dataset has been migrated.

## Required verification matrix

| Suite | Concrete cases / expected invariant |
|---|---|
| Money / ledger | Balanced entries; exact quantization; explicit rounding; reject zero/negative invalid amounts; property-based random balanced journals and reversals preserve zero trial-balance difference |
| Commands | Fault injected after source write, subledger, journal, audit and outbox: entire DB transaction rolls back; identical retry returns prior receipt; altered retry rejected |
| Concurrency | Two workers allocate last open $100 simultaneously: at most one $100 application succeeds; post/close race serializes; provider replay creates one intent/effect |
| Periods / immutable history | All imports/integrations/AI/admin paths respect locks; reopen requires authority and audit; old entry bytes unchanged after reversal |
| Subledgers | AR/AP/deposits/retainage/inventory/assets/payroll/cash reconcile to GL at cutoff; manual control-account exceptions explained |
| Scenarios | Residential fixture, retainage/release, split insurance payer, partial cash, supplier return, overpayment, credit memo, FX, locked-period reversal, intercompany elimination |
| Security | Cross-tenant/entity reference and export denied; field-level payroll privacy; support expiry; attachment access; malicious document instructions cannot authorize action |
| Integrations | Out-of-order event, repeated webhook, lost response, provider outage, stale mapping, tombstone, invalid signature and dead-letter operator repair |
| UX / field | Keyboard focus, screen-reader labels, mobile layout, empty/loading/validation/offline/conflict/denied/failed-sync; recoverable form errors preserve entered data |
| Recovery | DB/object restore, projection rebuild, queue restart, import resume and payment-status reconciliation after outage |

Current executable test output must be captured by the main app's test command. The above lists planned production cases; passing a pure in-memory routine cannot certify database rollback, concurrent sessions, true authentication or isolation. The schema has not been exercised against PostgreSQL in this delivery.

## Capacity test plan

Create synthetic distributions for a largest tenant (100 entities/500 branches/1m jobs/100m journal lines) and a separate SaaS aggregate mix. Include skew: one very large entity/job, aged history, many open invoices, many-cost-line jobs and long evidence manifests. Record row/attachment sizes, indexes, DB hardware/IOPS/region, pool limits, worker counts, commit durability and test seed.

Run 50 posting commands/sec for 60 minutes with distributions of 2, 10 and 100 lines per command; 1,000 concurrent users with recorded read/write think times; a 5× import burst for 10 minutes; large cancellable reporting jobs and a slow/noisy tenant in parallel. Report p50/p95/p99 latency, failure/retry rates, lock waits/deadlocks, DB CPU/IO, queue lag and cost per tenant. Targets: p95 ordinary reads <2 seconds, posting <3 seconds with no lost/duplicate/partial financial effects. Verify ledger/subledger totals after load, not just HTTP success. Limits become product claims only after a reproducible run passes and cost is funded.

## Customer and operator guide for this delivery

Use only the synthetic company. Start with the job workspace, inspect the original/revised contract and separate cost/cash measures, then follow available deposit, bill, completion invoice, application, receipt and reconciliation actions. Reports show the fixture's result and journal evidence. Reset the demo to repeat the workflow. Downloaded exports contain demonstration data. The interface should visibly distinguish pending changes and proposed actions from posted figures.

Run the repository's documented development/build/test commands from the main README. Re-run `powershell -NoProfile -ExecutionPolicy Bypass -File tools/rea/analyze.ps1` after source changes to refresh REA evidence. This override is process-local. A red/partial/stale REA status is an evidence condition, not a financial balance. Record actual deployment URL, custom-domain DNS/certificate status and test counts in the release handoff. Provision the production identity/database/queue/storage stack and pass this plan before entering real books or accepting customer payments.
