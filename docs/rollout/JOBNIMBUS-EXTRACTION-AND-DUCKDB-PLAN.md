# JobNimbus account extraction, DuckDB analysis and RoofUs migration

October 22, 2026. Sponsor states this is their own account and that they are an administrator. No credentials, authenticated session, source exports or account inventory have been provided to this workflow. **Actual extraction has not run.** This is a concrete proposed extraction/migration contract, not evidence of an exported database or a working connector.

## Recommended arrangement

`JobNimbus account → supported read-only API/report exports → private immutable raw files + attachment store → DuckDB inventory/reconciliation → reviewed RoofUs staging → controlled import`

DuckDB is the local analytical destination. It can query JSON/CSV and support mapping, duplicate analysis and financial control reports; it does not grant access to JobNimbus or extract records by itself. Preserve raw payloads beside the analytical database so schema inference never becomes the sole copy. DuckDB documents newline-delimited JSON ingestion and configurable typed columns. [DuckDB JSON loading](https://duckdb.org/docs/current/data/json/loading_json), [format settings](https://duckdb.org/docs/current/data/json/format_settings).

Firecrawl can extract visible web content and structured information from webpages. It is useful for public product documentation or specifically authorized page gaps after review; it is not a replacement for account-wide source IDs, complete pagination, binary attachment exports or financial reconciliation. Do not assume scraping one board includes archived/unassigned records or everything in related records. Do not send account credentials or customer attachments to a third-party scraping service without an explicit data-handling decision. [Firecrawl scrape documentation](https://docs.firecrawl.dev/features/scrape).

The recommended first path is a dedicated API key with the needed read permissions. JobNimbus documents API-key authorization with permissions derived from an access profile. Creating a key is an account action; administrator status alone is not a credential available to this process. Store the key privately on the server or locally, not in client JavaScript, the Netlify asset build, logs or model handoff ZIPs. Do not share the account password. [Platform authorization](https://developer.jobnimbus.com/docs/authorization), [API key setup](https://support.jobnimbus.com/how-do-i-create-an-api-key).

If no API key is desired, the operator can export Custom Reports and download record attachments through supported account tools. JobNimbus's backup guidance describes these separately. This supplies an export-led migration path without pretending to possess a raw SQL dump. [Account backup/export](https://support.jobnimbus.com/backup-or-copy-account-data).

## What “everything” means

Inventory every applicable object family and mark each **available, exported, excluded by agreement, permission-blocked, API-unavailable, or not used in this account**. Distinguish “zero records” from “could not enumerate”. Record source-account identity, entitlement/profile scope, date filters, inactive/archived visibility, API version and extraction cutoff. A complete authorized account copy is different from JobNimbus's private platform database, software source or other customers' data.

The following is an inventory checklist, not a claim that every family has an API endpoint or is enabled/exportable in this account:

| Family | Preserve / inspect | RoofUs destination or treatment |
|---|---|---|
| Contacts / companies | Stable source ID, names, addresses, types, links, inactive records | Reviewed customer/contact mapping; no silent merges |
| Jobs | Stable ID, primary/related contacts, addresses, workflow/status, assignments, timestamps | Job/property/lead mapping; source status retained separately |
| Workflows / custom fields | Definitions, option IDs/values and status meanings | Versioned mapping/configuration; unknown meanings unresolved |
| Team / assignments | Source user IDs, active state, role/assignee references | Identity crosswalk; never import passwords or elevate roles |
| Tasks / appointments | Ownership, due dates, related record and completion state | Operational staging; timezone mapping reviewed |
| Notes / activities | Original author/time, privacy, source record, external IDs | Provenance-preserving history, not invented native events |
| Photos / documents | Metadata, actual bytes, versions where exposed, hashes and direct ownership | Private evidence staging; scan before operational availability |
| Estimates / proposals | Versions available, lines, quantities, prices, tax, totals and status | Historical source documents; review before operational conversion |
| Signed documents | Original artifact and exposed signature metadata | Retain original evidence; do not invent legal acceptance or recreate signatures |
| Invoices | Lines, dates, due dates, totals, credits, recorded balance | Reconcile to QuickBooks and source documents; not automatic posting |
| Credit memos | Original invoice relationship, lines, amount and status | Preserve invoice links; avoid a second AR reduction on allocation |
| Recorded payments | Source reference, amount, date, links, exposed status | Observed source evidence; not automatically verified settlement or cleared cash |
| Budgets / Profit Tracker | Expected/actual categories, source references and dimensions | Job-cost mapping and reviewed reconciliation |
| Commissions | Basis, owner, recorded amount/status | Historical evidence; no payroll or payment instruction |
| Work orders | Related job, subcontractor, scope, status and files | Controlled production/subcontract staging |
| Material orders | Supplier, lines, tax, dates, status and attachments | Purchase/receipt source mapping; do not reissue an old order |
| Products / pricing | Catalog identity, units, pricing and availability if exposed | Versioned catalog import with unit review |
| Forms / templates | Definitions, responses, related records and access if exportable | Separate template and response staging; proprietary platform internals excluded |
| Messages / integrations | Exposed history/links only if explicitly in scope and permitted | Retain provenance; disable outgoing automations during migration |
| Archived/deleted data | What the account/API actually exposes at inventory time | Explicit visibility/retention gap; do not promise recovery of unavailable records |

JobNimbus lists multiple report families, including contacts/jobs, activities, estimates, invoices, credits/payments and optional work/material orders and budgets. This documents report capability, not guaranteed API parity. [Report types](https://support.jobnimbus.com/what-are-the-different-classic-reports-i-can-create).

## Extraction process

### 1. Establish access and coverage

Choose either an operator-created dedicated API key with restricted access, supported operator exports, or a support-assisted bulk export. Record the specific account and export scope. The next executable step requires a securely configured credential or source export files; neither is present yet. No credentials should be pasted into chat.

JobNimbus currently publishes both Platform API documentation and a support link to its older public API/Postman material. Do not guess endpoints or assume the two API surfaces share payloads, pagination or coverage. Confirm the supported API version for each entity against current documentation and the actual account. The support material also flags special handling for queries exceeding 10,000 items; test large populations rather than stopping at an apparent first page. No universal request-rate limit or export speed has been verified here. [Official API entry point](https://support.jobnimbus.com/how-do-i-create-an-integration-using-jobnimbuss-open-api).

### 2. Read-only capability probe

Use only the documented read/download operations. Enumerate accessible families, counts where reliable, page/cursor behavior, sorting/filtering, stable source IDs and update markers. Record 401/403/429 and unavailable endpoints without relabelling them empty data. Honor provider limits and Retry-After where supplied; start with bounded low concurrency and increase only after observing acceptable behavior. Never replay a source POST/PUT to discover data or test a guessed endpoint.

### 3. Representative sample

Start with approximately 100 records across types/states if available, plus 10–20 representative job chains. Include incomplete/completed/archived work, partial invoices, credits, recorded payments, custom fields, duplicates, inactive assignments and private/related attachments where present. This is a proposed sampling exercise; actual counts remain unknown. Compare to independently generated source reports using the same visibility and cutoff.

### 4. Immutable full export

Save original API response pages/report files privately, with source query/version, timestamps, page cursor, count and SHA-256. Normalize one versioned source-record envelope per JSONL row; retain the raw original. Checkpoint committed pages, resume without duplicating records, and make a failed/incomplete run visibly incomplete. Do not log access tokens or temporary signed download links. Never use a signed URL as the persistent identity of a file.

Use a supported snapshot/export facility if available. Otherwise record start/end times, capture a base population, perform a changed-since overlap pass using verified update semantics, and reconcile changes around the cutoff. Do not claim an atomic database snapshot from a long-running series of unrelated HTTP reads. Full-copy elapsed time depends on actual rows, attachment volume, source limits and permissions; it cannot be estimated from administrator status alone.

### 5. Attachments and relationships

Download actual file bytes and preserve record/file IDs, owner links, lengths, media types and hashes. Keep direct and related ownership distinct. JobNimbus explicitly says Download All on a contact excludes related records' files, and recommends opening those records or contacting Support for bulk help on high-volume records. Inventory contact and job attachments separately so the same bytes can be content-deduplicated without losing multiple ownership links. [Attachment export rules](https://support.jobnimbus.com/how-do-i-upload-or-download-documents-and-photos-in-jobnimbus).

Do not assume company documents, full revision histories, deleted data or hidden/private records are included. Track missing/permission-blocked items explicitly. Apply file scanning and review before making files available in operational RoofUs workflows.

### 6. DuckDB analysis layer

Proposed private location: `.private/jobnimbus/<account>/<run>/`. This belongs outside public assets and shareable ZIPs. A restricted backup/encryption/access policy must cover real customer data; a local database filename is not access control.

| Proposed table | Purpose |
|---|---|
| `export_run` | Account, source API/version, scope, cutoffs, start/end, completion state |
| `source_page` | Query/page metadata, original file/hash, count, retry/resume status |
| `source_record_version` | Run/entity/source ID/version or update time, raw JSON and content hash |
| `source_relationship` | Original parent/child IDs and relationship type |
| `attachment_version` | Source file/version/owner IDs, private path, size/hash and download state |
| `mapping_decision` | Versioned source-to-RoofUs IDs and approved transforms |
| `migration_exception` | Invalid/missing/duplicate/permission-blocked items and disposition |
| `control_total` | Source and staged totals by type, status, currency and cutoff |
| `reconciliation_result` | Count/relationship/money/file differences and reviewer decision |

Retain IDs as strings, addresses/ZIPs as text, timestamps with source timezone information, and original money strings. Normalize money through explicit reviewed decimal/currency rules into integer cents; never accept a floating-point SUM as the authoritative reconciliation. Keep original source classifications and nulls; unknown does not mean zero or false. Define typed tables after inspecting actual source schemas rather than guessing columns from UI labels.

No DuckDB file has been created from real account data in this work. No schema/connector is represented as implemented by this design table.

### 7. Staged RoofUs import and sign-off

Keep initial imports out of production posting and outgoing providers. Preserve `(source system, account ID, entity type, source ID)` as a unique identity and make import commands replay-safe. Record mapping versions and unresolved duplicates. Import historical business evidence through a deliberately designed migration contract; do not manufacture native independent approvals, signature events or payment settlement from source status labels.

Perform a full dry run and repeat it. Reconcile populations, children, files and independently sourced monetary controls. Resolve critical exceptions and demonstrate backup/restore before a bounded cutover. Confirm QuickBooks authority and the specific edition/integration boundary first; a recorded JobNimbus payment and a QuickBooks entry can describe the same business event and must not be double-posted.

## Migration acceptance KPIs

| Control | Proposed acceptance |
|---|---|
| Population accountability | 100% of inventoried in-scope IDs classified once as verified import, quarantine or approved exclusion |
| Critical source records | 100% verified for released active-job/financial scope |
| Relationship integrity | Zero released orphan/misassigned relationships |
| Financial controls | Zero unexplained cents by agreed population/currency/cutoff; timing and classification exceptions explicit |
| Attachment integrity | ≥99.5% overall proposal and 100% critical accepted evidence; unknown inventory is not a passing denominator |
| Replay/resume | Repeat extraction/import does not duplicate records or effects; interrupted runs remain identifiable |
| Credentials/private data | No keys, session captures or customer exports in public builds or model handoff packages |
| Source changes | Zero deliberate writes to JobNimbus during read-only extraction |

## Current action register

| Item | Status |
|---|---|
| Sponsor confirms own-account administrator access | Confirmed by sponsor, October 22 |
| Public API/export documentation investigated | Completed; sources linked above |
| Dedicated integration key configured for this workflow | Not provided/configured |
| Supported account export files available locally | Not provided |
| Actual entity counts, permissions and attachment volume | Not inventoried |
| Read-only extractor / DuckDB loader implementation | Proposed, not implemented |
| Actual source records downloaded / imported | None in this task |
| Source deletion/write, financial release or cutover | Not performed |

The immediate operational choice is API-assisted export using a privately configured dedicated key, or manual supported report/attachment exports. Once one of those inputs is available, inventory can replace the unknowns with measured scope and throughput.
