# Phase 5D — customer billing and receivables preparation

Implemented for local synthetic US/Texas development. QuickBooks remains authoritative. Customer billing is available in the protected workspace alongside all prior modules and sample accounting. Production remains unreleased.

## Delivered workflow

Four reviewed record types cover billing policies, contract billing authorities, partial customer invoices and linked credit memos. Policies pin independently accepted financial profile, typed chart and open monthly period versions. They explicitly declare earned-progress recognition, AR/revenue/tax accounts and customer sales-tax treatment. Supplier expense-tax policy does not establish customer sales-tax authority. Deposits and retention must explicitly be none; unconfigured or unsupported treatments block review. No tax rate, legal exemption or jurisdiction determination is inferred.

Billing authority pins an actual converted, independently accepted synthetic contract, executed delivery, conversion snapshot, current active customer/job and clean private evidence. Milestone base and tax authorization aggregate within frozen contract-line amounts. Separately approved progress and its proof cap invoices. Production completion, internal budgets and unsupported commercial changes cannot create customer billing capacity.

Invoices select exact accepted policy and authority versions, dates, due date, terms, private proof and milestone allocations. Whole-cent arithmetic prepares balanced AR/revenue/tax lines. Concurrent approvals serialize remaining base/tax capacity. Pending corrections retain accepted claims; accepted claims cannot be removed or reduced. Updated invoices may append approved progress through independent review. References are normalized and retain their identity.

Credits select an actual accepted invoice and reverse its original account treatment within separate remaining base/tax limits. Tax-only credits are supported. Credits remain unapplied and never automatically reopen invoice progress capacity or establish cash settlement. Compatible current policies can select a new open period without rewriting original invoice evidence.

## Control, interface and recovery

Migrations 028 and 029 add three forced-RLS billing tables and a scoped active-branch lock helper: 89 scoped runtime tables. Append-only versions and command receipts commit atomically with records. Protected /v1/customer-billing routes require billing grants plus current financial entity/branch, source and private-document access. CSRF, optimistic revisions, exact hashes, separate reviewer and stable command keys protect mutations. Source/customer/job/branch locks prevent authority changes during admission.

Customer billing provides four tabs, exact USD inputs, source choices, explicit readiness checks, independent review and lazy immutable history. An uncertain save keeps the same command and key and locks editing until replay resolves. Accepted invoice/credit JSON exports are private and recheck current authority and proof. Frozen review calculations and current remaining capacity are separately labelled, so unrelated peer invoices do not invalidate original source lineage.

Coherent recovery includes billing with all earlier manifests in the same exported database snapshot and dump. It validates immutable root/history/command correspondence, actual private bytes, compact source hashes, frozen contract limits, reproduced accounting and retained claims. The isolated restore fixture contains three billing records and ten versions; original command replay and pending-correction recovery are exercised.

Independent read-only review identified tax-only credit handling and active source-branch locking issues. Both were corrected and rechecked; no important findings remained. Browser checks cover eight workflow groups, including a committed response loss, separate reviewer, exact partial invoice and linked credit, mobile history, correction recovery and signed-out/CSRF denials. Preview checks preserve existing canonical records, private bytes, audit, histories, accounting screens and zero billing fixtures. Public build checks cover 54 files and restricted internal routes.

## Verification status and limits

See [machine-readable verification](phase5d-verification.json), [browser workflow](phase5d-browser-verification.json), [restore](phase5d-restore-verification.json), [preservation](phase5d-preview-preservation.json), [preview login](phase5d-preview-login.json) and [public boundary](phase5d-public-build-scan.json). Final verification: **311 API/database/recovery tests + 29 application tests = 340 passing**, including ten billing checks. All eight browser workflow groups and the 250-version payable-history scenario passed with no page errors. API/UI builds passed with 1626 UI modules. Coherent restore/replay, unchanged preview hashes and the 54-file public boundary scan passed.

Preparation approval does not deliver an invoice, post AR or shadow journals, receive/apply cash, apply credits, file tax or write QuickBooks. Existing Phase 5C shadow journals remain separate. Production identity/scanning, real company/controller acceptance, supported recognition/deposit/retention/change contracts, provider reconciliation and pilot acceptance remain open. Proposed next development: [Phase 5E controlled customer AR shadow posting and reconciliation](PHASE-5E-NEXT-SLICE.md).
