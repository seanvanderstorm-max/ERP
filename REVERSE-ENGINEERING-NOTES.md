# Public software investigation and REA plan

Research date: October 15, 2026.

## What was actually inspected

1. [REA's public site](https://rea.tools/) and [installation guide](https://rea.tools/get-started/).
2. Public repository pages for [ERPNext](https://github.com/frappe/erpnext), [Odoo](https://github.com/odoo/odoo), and [Akaunting](https://github.com/akaunting/akaunting).
3. ERPNext's [general ledger source](https://raw.githubusercontent.com/frappe/erpnext/develop/erpnext/accounts/general_ledger.py), read directly through the web tool.
4. The official [ERPNext demo landing page](https://erpnext-demo.frappe.cloud/) and [application path](https://erpnext-demo.frappe.cloud/app).

The demo landing page is publicly readable. Its application path redirected to login. Thus this research did not establish a no-login interactive accounting application. Public source code is accessible without a GitHub login.

No REA tool is connected in this session. REA was not installed or executed, and no runtime accounting behavior was tested. Its documentation describes agent setup and a restart; visiting rea.tools alone does not expose a running inspection service. Source reading was sufficient for the current prompt-design task. This report does not claim proprietary back-end access, a complete code audit, or a successful software reconstruction.

## Focused source findings

In the publicly read ERPNext `general_ledger.py`, `make_gl_entries` performs accounting-period and account validation and routes cancellation to reversal handling. Its merge keys include project and finance-book identity. The file also includes debit/credit difference handling and rounding logic, checks freezing dates when saving, and provides a reversal routine that retrieves original entries with a locking query.

These observations motivate explicit posting validation, preserved dimensions, period locks, correction lineage, and concurrency tests in our design. They do not prove complete system correctness: surrounding services, permissions, database transactions, and tests were not examined. The viewed URL tracks `develop`; a future reproducible investigation must pin a commit SHA and record file hashes. [Inspected source](https://raw.githubusercontent.com/frappe/erpnext/develop/erpnext/accounts/general_ledger.py).

## Reference candidates

| Candidate | Why inspect it | Access / scope |
|---|---|---|
| ERPNext | Ledger, documents, procurement, projects, accounting dimensions | Public repository identifies GPL-3.0; use exact-version license review before incorporating code. Public app demo required login in this check. |
| Odoo | Accounting document models and integration with other business apps | Public Community repository; do not infer that every marketed Enterprise capability is in Community. Verify module licenses and selected version. |
| Akaunting | Small-business accounting UX and modular application structure | Public repository describes a small-business/freelancer product. Inspect current license and module scope; do not assume complete enterprise or double-entry coverage from its name. |

Repository access and source availability are not permission to reuse branding, private data, or every commercial module. Preserve provenance and make an explicit extension-versus-original-implementation decision before importing code.

## REA investigation prompt for the implementation phase

Use this after selecting a pinned local open-source target or a permitted demo:

> Investigate a local, synthetic-data accounting instance using REA if available. First report the target repository, commit, license, local URL, runtime version, and available inspection tools. If REA is unavailable, inspect its official setup documentation, identify exact configuration changes and restart requirements, and report the limitation accurately. Use direct source inspection for work that can proceed independently.
>
> Trace one feature: posting and reversing a customer invoice with a partial payment. Map the UI action to the API/controller, validation, authorization, journal construction, database transaction, payment allocation, outstanding balance, reporting update, and audit record. Capture function names, file locations, input/output examples, and test evidence.
>
> Repeat with a duplicate request, an unbalanced entry, a closed accounting period, a concurrent payment, a cross-tenant/entity reference, and a reversal. Separate source observations from runtime observations and hypotheses. Do not infer database or server-side behavior from browser JavaScript alone.
>
> Produce a behavior specification, state-transition diagram, posting table, failure matrix, reproducible tests, and adaptation recommendations for roofing deposits, supplements, retainage, and job cost dimensions. Build original interfaces and business rules unless code reuse has been explicitly selected with its license obligations understood. Use only synthetic records and authorized environments.

## Investigation deliverables still required

- Pinned repository/version and source inventory.
- Local reproducible setup with synthetic company and roles.
- Runtime traces and tests for invoice, payment, reversal, and reconciliation.
- Evaluation of licensing, extension hooks, upgrade stability, and data export.
- Roofing fit-gap analysis and an architecture decision.

These are future implementation tasks, not completed results of this research pass.
