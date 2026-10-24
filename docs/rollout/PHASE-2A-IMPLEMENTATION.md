# Phase 2A — CRM foundation delivery

October 17, 2026. Implemented and verified in synthetic development. Phase 2 is not released: inspection, estimating, proposals, signatures and lead-to-job conversion are later increments.

## Delivered workflow

Open **Leads** in the protected RoofUs workspace. Create a lead against an existing canonical customer, property and assigned branch. Set a title, source, permitted owner, stage and optional next action/date. Search by title, customer, address or source; filter stages and overdue, today or missing follow-ups. Dates remain date-only values; the browser's local calendar determines the today/overdue filter.

The first stages are New, Contacted, Qualified, Won and Lost. Authorized administrators can change their labels, ordering and enabled state. Semantic codes remain stable. Qualified/Won require a qualification note; Lost requires a reason. Closed leads cannot retain an outstanding next action/date. An explicit reviewed reopening returns a closed lead to an open stage. Won records a CRM disposition only.

Creating another lead for the same customer/property/branch requires review of a currently visible open candidate. The interface presents candidates and requires selecting the reviewed lead. It creates a separate lead and retains that acknowledgment in activity history. It does not merge customer or property masters.

Each create, edit, note and stage configuration command has an idempotency key. Edits, notes and configuration require the current revision. Lost-response retries retain the exact payload/key/revision; stale revisions require explicit refresh and review. Every accepted command appends an immutable before/after activity record and a receipt in the same PostgreSQL transaction. Notes increment the lead revision, so simultaneous notes/edits cannot silently overwrite each other.

## API and access contract

| Route | Behavior |
|---|---|
| `GET /v1/crm/leads` | Branch-filtered cursor list, `limit` 1–100 and optional `afterId` |
| `POST /v1/crm/leads` | Capture linked lead; `Idempotency-Key` required |
| `GET /v1/crm/leads/duplicates` | Visible open candidates for explicit customer/property/branch IDs |
| `GET /v1/crm/leads/:id` | Current visible lead |
| `PATCH /v1/crm/leads/:id` | Revisioned edit, with `If-Match` and `Idempotency-Key` |
| `GET /v1/crm/leads/:id/activities` | Complete revision history through `afterRevision`/`limit` pagination |
| `POST /v1/crm/leads/:id/activities` | Add note; both command headers required |
| `GET /v1/crm/stages` | Scoped pipeline configuration |
| `PATCH /v1/crm/stages/:code` | Revisioned, idempotent label/order/enabled configuration |
| `GET /v1/crm/owners` | Active permitted members with intersecting assigned branches |

Reading requires `leads:read`; capture additionally requires `leads:create`; edits/notes require `leads:update`; configuration requires `leads:configure`. Coherent internal recovery export additionally requires `leads:export`. Grants are explicitly assigned by the existing membership provisioning tool. Browser commands also use the existing cookie/session and CSRF boundary. Owners must be active members in the same tenant/entity and assigned branch with `leads:read`. No provider-specific login dependency was introduced.

Migration `004_crm_foundation.sql` adds `lead_stage`, `lead`, `lead_activity` and `lead_receipt`, forced tenant/entity RLS, composite links, indexes and restricted runtime grants. Existing customer/property/branch relationships are immutable on a captured lead in this increment. Future reassociation/merge/conversion needs an explicit lineage-preserving command. History and receipts cannot be updated or deleted by the runtime role. Readiness now checks all 17 scoped tables and CRM history/receipt immutability.

## Test and preview isolation

The user preview stays in the existing marked `roof_phase1a_test` database on port 55439. All fixture-resetting API/browser tests now require **roof_phase2a_test**, marker `roof_phase2a_synthetic`, and a separate restore database `roof_phase2a_restore`. The API test command requires `.local/test.env`; missing configuration fails. The fixture helper rejects the preview database before opening a connection, including environment-variable overrides.

From `services/roof-api`, after the existing local cluster setup:

```powershell
node --env-file=.local/development.env scripts/prepare-isolated-tests.mjs
npm test
# Build the root React app before the browser check.
$env:ROOF_BROWSER_SYNTHETIC='roof_phase2a_synthetic'
node --env-file=.local/development.env --env-file=.local/test.env tests/browser/verify-crm.mjs
```

The CRM browser suite uses port **8788**. The preserved preview uses **8787**, the separate interactive test issuer and the user-requested **admin / admin** login. Its launcher applies additive migrations and seeds organization/default stage rows with `ON CONFLICT DO NOTHING`; it never invokes the fixture reset helper. A server restart changes the controlled issuer and requires signing in again. Credentials/configuration and database archives remain ignored local files.

The restore helper observes one exported PostgreSQL snapshot for canonical records, document bytes/manifests, CRM stages/leads/history/receipts and `pg_dump`. It compares restored CRM contents, invalidates restored transient sessions and verifies safe command replay. This remains a small synthetic recovery check, not a production RPO/RTO claim.

## Verification and limits

See [verification](phase2a-verification.json), [14 browser checks](phase2a-browser-verification.json), [preview preservation](phase2a-preview-preservation.json) and the [execution ledger](PHASE-2A-EXECUTION-LEDGER.md). Real PostgreSQL tests exercise parallel connections, identical retries, competing edits, duplicate capture races, failed-history rollback, revision pagination, branch/company denials and restored CRM lineage. A fresh independent review found a preview-reset fallback; the fix is regression-tested and the reviewer confirmed resolution.

No live lead import, outbound reminder/message, job conversion, commercial approval, document reassignment or financial posting is included. QuickBooks/AccuLynx remain existing systems. Identity/scanner selection, retention/storage operations, pilot policies, controller/operations acceptance and real-data sign-off remain open gates.
