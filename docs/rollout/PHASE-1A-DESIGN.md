# Phase 1A — persistent, scoped operational records

October 16, 2026. Written subproject design derived from the approved master direction. Status: approved for direct implementation by the sponsor; implemented and verified for synthetic development. Full Phase 1 and real-data release remain open.

## Outcome and boundary

Build an independently testable foundation that stores synthetic tenants, legal entities, branches, customers, properties, and jobs in a real PostgreSQL database. Expose scoped create/list/read/edit operations through a separate local API, with durable audit, idempotency for create, and revision checks for edit. Preserve the existing React accounting sample and separate calculation backend.

P1A is one subproject of P1. P1B delivers real identity/session lifecycle and current permission resolution. P1C delivers private attachments, scanning/storage integration, full audit/export/restore operations. P1D delivers the protected operational UI and complete Phase 1 acceptance. P1A has no real users, real customer data, financial posting, provider connection, or production release.

## Why this slice

Adding more browser screens would leave all modules dependent on local state. Replacing the financial core first would require unknown QuickBooks interfaces and unapproved policies. A small persistent operational core establishes shared identifiers and reliable boundaries without deciding whether future accounting is integrated, extended, or original.

Continue using the current monorepository. Create `services/roof-api/` as a separate TypeScript package with a lockfile and Node test runner. Keep root build/deployment unchanged. Use PostgreSQL as proposed in prior architecture, scoped to new schema `roof_ops`; do not execute `db/001_financial_foundation.sql` as if it implements this design. Select supported package/runtime versions and validate their official documentation when implementation begins.

## Data model

Every row has `tenant_id`; every operational object also has `entity_id`. Branch-scoped objects have `branch_id`. Use UUID identities and composite foreign keys that include scope. Tenant/legal entity/bootstrap administration is handled by an explicit development seed/migration role, never a normal API request that invents its own grants.

| Object | Required fields | Relationships / lifecycle |
|---|---|---|
| Tenant | id, slug, created_at | Provisioned explicitly for development |
| Legal entity | tenant_id, id, code, name | Composite tenant/entity key |
| Branch | tenant_id, entity_id, id, code, name | Belongs to legal entity; disabled flag |
| Customer | scoped IDs, display_name, revision, disabled_at, timestamps | Entity-level party; no banking/tax identifiers in this slice |
| Property | scoped IDs, customer_id, address_line1, city, state_code, postal_code, revision, timestamps | Same-entity customer; US state as validated two-letter input, not inferred tax rule |
| Job | scoped IDs, branch_id, customer_id, property_id, number, name, state, revision, timestamps | Same-entity property/customer, customer agreement enforced by relationship validation; `draft`, `ready`, `archived` only |
| Command receipt | tenant_id, entity_id, actor_id, key, request_hash, response, timestamps | Same normalized request replays stable response; changed payload conflicts |
| Audit event | tenant/entity, object kind/id, action, actor, before/after revisions, command_id, timestamp | Append-only runtime grant; no sensitive bulk body dump |

Normalize display text by trimming; enforce lengths and reject empty names. State code is exactly two uppercase letters; ZIP is a string and preserves leading zeros. Disable referenced customers instead of deleting them. Job status has no implication for contract acceptance, earned revenue, or financial close.

## Scope and authorization contract

`RequestContext` contains authenticated subject, server-derived tenant/entity, permitted branch IDs, action grants, and request ID. It is constructed by an injected authenticator and current grant resolver. The body, query string, or `X-Tenant-ID` header never authorizes scope.

P1A injects a deterministic synthetic identity adapter only in automated tests. The standalone server requires an authenticator configuration and refuses normal startup when it is absent. No development backdoor or default shared password is shipped. Production authentication is not marked implemented until P1B replaces the test adapter and passes expiry/revocation tests.

All database work uses `withScope(context, fn)` on a leased connection and transaction-local scope. Runtime role is not owner, superuser, or `BYPASSRLS`; forced row-level policies and composite FKs enforce tenant/entity boundaries. API action/branch checks supplement row policies. Test connection-pool reuse explicitly so the next request cannot inherit a previous tenant's settings.

## API contract

Base route: `/v1/operating-records`. Routes do not accept actor or tenant fields as authority. Create/list/get/update for customers, properties, and jobs are authenticated. Tenant/entity/branch lists expose only grants resolved for the request. Pagination uses bounded `limit` (1–100) and stable ordered continuation; inaccessible object IDs return a non-disclosing 404.

Create requires `Idempotency-Key`; request hash binds subject, scope, route and normalized payload. The source insert, command receipt, and audit append commit in one transaction. Identical retry returns the original result; conflicting reuse returns `409 IDEMPOTENCY_CONFLICT`. Two concurrent identical commands must create one object.

Update requires `If-Match` revision; SQL compares the expected revision and increments it on success. A conflict returns `409 REVISION_CONFLICT` without changing record or audit. Reject unknown payload keys, invalid relationships, inactive referenced records, and out-of-scope branches. No hard-delete endpoint in this slice.

Error contract: `400 INVALID_REQUEST`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, non-disclosing `404 NOT_FOUND`, `409 IDEMPOTENCY_CONFLICT`, `409 REVISION_CONFLICT`, `422 INVALID_RELATIONSHIP`, and bounded service/database errors without sensitive details. Health response exposes readiness, not credentials or all tenant names.

## Audit, export, and recovery boundary

P1A persists a minimal append-only audit and proves record recovery by database restart and an isolated dump/restore rehearsal of synthetic fixtures. P1C adds private file manifests and business-operated recovery. No RPO, RTO, compliance certification, or immutable-storage guarantee is claimed in P1A.

The runtime cannot edit/delete audit rows. Migration owner is separate. Restored fixtures must preserve object IDs, relationships, revisions, command receipts and audit counts. Replaying a successful request after restore returns the original receipt rather than recreating the record.

## Acceptance and handoff

See [atomic backlog](PHASE-1A-BACKLOG.csv) and [implementation plan](../superpowers/plans/2026-10-16-roof-phase-1a-foundation.md). Acceptance includes valid customer→property→job; forbidden cross-entity references; branch denial; pooled-connection isolation; idempotent/concurrent create; stale edit; rollback after audit failure; inaccessible list/get behavior; preserved restart; and isolated restore.

Do not substitute an in-memory database for PostgreSQL when asserting RLS, transaction or concurrency behavior. Without a dedicated test database, the slice remains unverified and cannot satisfy its gate. A dedicated local/container or managed development instance must be available before those tasks execute. No live QuickBooks/AccuLynx account is needed for P1A.
