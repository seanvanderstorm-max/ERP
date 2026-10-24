# ROOF Phase 1A Operational Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. Recommend direct execution in this chat using executing-plans; do not dispatch subagents unless that method is explicitly selected.

**Goal:** Persist synthetic customer/property/job records in real PostgreSQL with scoped access, durable audit, idempotent creation, revision-controlled changes, and recovery evidence.

**Architecture:** Add an isolated `services/roof-api` package and `roof_ops` schema alongside the current demo. An injected identity/grant boundary supplies server-derived request context; P1A tests exercise it using synthetic principals, while ordinary server startup fails closed until a real verifier is configured in P1B. All operational mutations run in a scoped database transaction.

**Tech Stack:** TypeScript, Node.js, Fastify, PostgreSQL, `pg`, JSON Schema route validation, Node test runner. Select exact supported versions from official documentation at execution, pin them in the package lockfile, and record the runtime in evidence. No cloud resource is selected by this plan.

**Spec:** [Phase 1A design](../../rollout/PHASE-1A-DESIGN.md), [master specification](../../../reports/ROOF-ERP-MASTER-BUILD-PROMPT-V2.md), [phase prompts](../../../reports/ROOF-ERP-PHASE-EXECUTION-PROMPTS.md).

## Global constraints

- US-first; first operating state Texas; current company software QuickBooks and AccuLynx.
- Sage informs accounting depth; Canadian payroll/tax behavior is not a US localization.
- Synthetic data only in P1A; no customer/provider/live accounting credentials.
- Tenant, entity, branch, subject and grants derive from verified server context, never client authority fields.
- Do not execute the unvalidated financial schema as the operational schema.
- No product deployment or external communications/payments in this slice.
- Preserve the public demo and calculation backend behavior and their independent packages.
- PostgreSQL integration checks must run against real PostgreSQL with restricted runtime grants; do not silently skip them or replace them with an in-memory emulator.
- No git blanket stage/commit: the repository has no commits and contains substantial untracked vendor research. Stage task-owned files only if a commit is performed.

## Review focus

1. Pooled connection reuse: request B must never inherit request A's tenant settings; Task 2 owns the regression.
2. Same-entity but wrong customer/property pairing: a job cannot refer to a property owned by a different selected customer; Task 4 owns the regression.
3. Two simultaneous identical create requests: one accepted object and one durable receipt; Task 5 owns the regression.
4. Audit insert failure after business insert: entire transaction rolls back; Task 5 owns the regression.
5. Restoration followed by idempotent retry: restored records/receipts remain stable; Task 7 owns the regression.

## Execution dependencies and sequencing

Review/accept this plan and select direct or delegated execution before code changes under the planning workflow. A dedicated empty PostgreSQL development/test database and separate migration/runtime credentials are required before Task 1 can be verified. No runtime was established during baseline discovery; `docker`/`psql` were absent from PATH and Windows service inspection was denied. This is an environment dependency, not proof PostgreSQL is uninstalled everywhere.

Prefer an existing dedicated development connection supplied through environment configuration. If none exists, choose and authorize a local runtime setup or managed development instance before provisioning. Do not use company production databases, infer credentials from unrelated configuration, or silently substitute a different persistence architecture. Draft code may proceed only with an explicit unverified status; no Phase 1A completion without real database tests.

Tasks 1â€“2 establish persistence/isolation; 3 defines server contracts; 4 implements read/domain behavior; 5 adds mutation guarantees; 6 exposes the scoped API; 7 verifies recovery and handoff. No task is a production authentication release.

## File map

All files below are new unless marked otherwise. Paths are repository-relative within `services/roof-api/`.

| File | Responsibility |
|---|---|
| `package.json`, `package-lock.json`, `tsconfig.json` | Isolated dependency/build/test contract |
| `.env.example`, `.gitignore` | Nonsecret variable names and local output exclusions |
| `src/config.ts` | Validate runtime configuration without exposing secrets |
| `src/db/migrations/001_operating_records.sql` | Operational schema, keys, constraints, policies and grants |
| `src/db/migrate.ts` | Ordered migration runner with advisory lock and recorded checksums |
| `src/db/scope.ts` | Leased connection, transaction-local scope, commit/rollback/release |
| `src/auth/context.ts` | RequestContext/Authenticator interfaces and permission enforcement |
| `src/domain/records.ts` | Canonical input validation and relationship rules |
| `src/domain/errors.ts` | Stable safe error codes |
| `src/records/repository.ts` | Parameterized scoped list/get/create/update persistence |
| `src/commands/receipt.ts` | Normalized payload hash and idempotent execution |
| `src/audit/append.ts` | Minimal append-only audit insertion |
| `src/http/app.ts`, `src/http/schemas.ts` | Fastify construction, routes and strict schema validation |
| `src/server.ts` | Loopback startup, configuration/readiness, shutdown; fail closed without authenticator |
| `tests/helpers/database.ts`, `tests/helpers/principals.ts` | Dedicated database lifecycle and synthetic authorized contexts |
| `tests/*.test.ts` | Real DB and injected HTTP tests per task |
| `scripts/seed-development.ts` | Explicit synthetic fixtures, separate owner role |
| `scripts/export-development.ts`, `scripts/verify-restore.ts` | Scoped fixture manifests and restore checks |
| `README.md` | Setup, commands, role separation and exact release boundary |

Existing root package, demo source, calculation backend, public publishing list, and Netlify configuration are outside this slice. Update only the nested rollout status/backlog and new package files unless a reviewed dependency requires otherwise.

## Shared interfaces

Define the interfaces once and use these exact field names:

```ts
export type RequestContext = Readonly<{
  subject: string;
  tenantId: string;
  entityId: string;
  branchIds: readonly string[];
  grants: readonly string[];
  requestId: string;
}>;
export type Authenticator = (authorization: string | undefined) => Promise<RequestContext>;
export type RecordKind = 'customers' | 'properties' | 'jobs';
export type RecordRow = {
  id: string; tenantId: string; entityId: string; revision: number;
  createdAt: string; updatedAt: string;
} & Record<string, unknown>;
export type CreateRequest = {
  kind: RecordKind; key: string; payload: Record<string, unknown>;
};
export type UpdateRequest = {
  kind: RecordKind; id: string; expectedRevision: number;
  payload: Record<string, unknown>;
};
```

Use `ApiError(code, status, message)` from `src/domain/errors.ts`; public messages contain no database names, credentials, SQL, or inaccessible tenant details. Never accept dynamic SQL table identifiers directly from the request. Map `RecordKind` through a fixed internal table allowlist.

## Task 1 â€” real database migration and synthetic fixtures

**Files:** package/build/config; migration runner and SQL; test database helper; seed script; `tests/migration.test.ts`.

**Consumes:** explicit `DATABASE_URL` for runtime and `MIGRATION_DATABASE_URL` for owner; dedicated test database. **Produces:** schema `roof_ops`, migration receipt/checksum and two-tenant fixtures.

- [x] Confirm database identity is the intended isolated development/test target. Require an explicit test-database marker before fixture reset; never drop an inferred database name.
- [x] Write failing migration checks: migration applies once; rerunning does not duplicate it; altered recorded migration checksum is rejected; runtime role has no schema-create privilege and is neither owner nor `BYPASSRLS`.
- [x] Create package scripts `build` (`tsc -p tsconfig.json`), `test` (`npm run build` then compiled Node tests), `migrate`, `seed:development`, and `start`. Keep `tests` compiled under the same configuration with imports resolving as ES modules.
- [x] Define the eight object families from the design. Use composite tenant/entity keys and references; add the property/customer uniqueness needed for a job's combined relationship. Set revision default 1 and nonnegative/positive constraints consistently.
- [x] Add a migration ledger with filename, SHA-256 and application time. Acquire one advisory transaction lock during migration. Never change an already-applied migration in place.
- [x] Seed two synthetic tenants, entities, and branches using fixed UUID fixture IDs and no actual customer details. Runtime credentials are distinct from migration owner.
- [x] Run `npm test` in the new package against PostgreSQL. Record role identity and server version with secrets redacted. Task remains unverified if database access is unavailable.

Constraint intent:

```sql
-- Every referenced operational identity includes scope.
UNIQUE (tenant_id, entity_id, id, customer_id)
-- Job relationship must use this complete property/customer tuple:
FOREIGN KEY (tenant_id, entity_id, property_id, customer_id)
  REFERENCES roof_ops.property(tenant_id, entity_id, id, customer_id)
```

This constraint supplements ordinary `property_id` and customer references; use the same UUID types and scope columns throughout. Do not put actual addresses from the user's company in fixtures.

## Task 2 â€” transaction scope and database isolation

**Files:** `src/db/scope.ts`, migration policies/grants while migration remains unapplied to accepted environments, `tests/isolation.test.ts`.

**Consumes:** `RequestContext`, pg pool with runtime credentials. **Produces:** `withScope<T>(pool, context, fn): Promise<T>`; `fn` receives a leased transaction client.

- [x] Write a test that scopes tenant A, reads its records, releases the connection, then scopes B with pool size one and proves A is absent. A raw runtime query without context must see no scoped rows.
- [x] Write cross-tenant/entity insert/reference tests and a direct runtime audit-update/delete denial test.
- [x] Implement transaction-local settings using parameterized `set_config`; commit only after callback success; rollback on every exception; release the connection in `finally`.
- [x] Force RLS on scoped tables and create policies for both `USING` and `WITH CHECK`. Restrict schema/table/function grants explicitly; migrations run as owner, API runs as runtime role.
- [x] Test failure before commit and verify another connection observes no partial record. Run the complete isolation suite under the runtime role, not only the migration owner.

Core transaction shape:

```ts
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.entity_id', $2, true)",
    [context.tenantId, context.entityId]);
  const result = await fn(client);
  await client.query('COMMIT');
  return result;
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
}
```

RLS compares scope to `NULLIF(current_setting('app.tenant_id', true), '')::uuid` and the equivalent entity setting. Missing settings must fail closed. Validate context UUIDs before entering the transaction and normalize database errors to safe API errors.

## Task 3 â€” authenticated context boundary and strict inputs

**Files:** auth context, domain records/errors, HTTP schemas, synthetic principals, `tests/contracts.test.ts`.

**Consumes:** shared interfaces. **Produces:** `requireGrant(context, action, branchId?)`, `validateCreate(kind, payload)`, `validateUpdate(kind, payload)`.

- [x] Write rejection tests for absent context, missing grant, branch outside context, unknown fields such as `tenantId`/`actorId`, empty names, oversized fields, malformed UUID, nonstring ZIP, and unknown record kind.
- [x] Define explicit allowlisted fields. Customer: `displayName`; property: `customerId,addressLine1,city,stateCode,postalCode`; job: `branchId,customerId,propertyId,number,name,state`. Updates cannot replace identity/scope, and relationship changes require the same validation as create.
- [x] Normalize text by trimming; name limits 1â€“200, address line 1â€“250, city 1â€“120, job number 1â€“64, postal code string 1â€“20. Require state code `/^[A-Z]{2}$/` and job state in `draft|ready|archived`. Use actual API schemas with `additionalProperties:false`.
- [x] Implement stable errors and a synthetic test authenticator that maps known test tokens to predeclared contexts. Keep it under `tests/`; normal server code cannot import it.
- [x] Test that changing an `X-Tenant-ID` header or body field never changes authorization and that a supplied actor ID is rejected, not silently trusted.
- [x] Run contract tests. Document P1B as required for real login/revocation; do not label test identity as production authentication.

Example isolated grant assertion:

```ts
assert.throws(() => requireGrant(tenantAReader, 'jobs:create', branchAId),
  (e: unknown) => e instanceof ApiError && e.code === 'FORBIDDEN');
```

`tenantAReader` and `branchAId` are exported fixed fixtures from `tests/helpers/principals.ts`; define separate A-writer and B-writer fixtures with different tenant/entity/branch IDs.

## Task 4 â€” scoped records and relationship persistence

**Files:** `src/records/repository.ts`, domain validation, `tests/records.test.ts`.

**Consumes:** scoped transaction client and validated input. **Produces:** `listRecords`, `getRecord`, `insertRecord`, `updateRecord` used only inside a scoped command/transaction.

- [x] Write customerâ†’propertyâ†’job persistence tests. Include same-entity wrong-customer/property pairing, disabled customer, ungranted branch, duplicate job number, and out-of-scope `getRecord`.
- [x] Implement fixed table/column mappings and parameterized queries. Include explicit scope predicates in addition to RLS. Never concatenate user-supplied identifiers.
- [x] Implement list pagination: default 25, max 100, stable ID order, `afterId` UUID cursor scoped to the same query. Jobs list includes only permitted branches; empty grant list returns no jobs.
- [x] Implement `getRecord` with inaccessible/not-found equivalence. Compare property ownership with selected customer for jobs; rely on composite DB relationships as the final race-safe check.
- [x] Implement update with `WHERE ... revision = expectedRevision` and `revision = revision + 1`. Return the new revision. If no row changes, safely distinguish accessible stale row from inaccessible/not-found without leaking protected identity.
- [x] Verify rows persist from a second pool after the first closes. Run real database relationship tests.

Update SQL pattern, using only fixed allowlisted columns:

```sql
UPDATE roof_ops.customer
SET display_name = $1, revision = revision + 1, updated_at = clock_timestamp()
WHERE tenant_id = $2 AND entity_id = $3 AND id = $4 AND revision = $5
RETURNING *;
```

## Task 5 â€” atomic audit, create idempotency, and edit history

**Files:** command receipt, audit append, repository integration, `tests/commands.test.ts`.

**Consumes:** `CreateRequest`, `UpdateRequest`, `RequestContext`, `withScope`. **Produces:** `createRecord(pool, context, request)` and `editRecord(pool, context, request)` returning record plus command/audit identity.

- [x] Write a concurrent test calling `createRecord` twice with the same subject/scope/route/key/payload. Assert one record, one receipt, one audit create event, and equivalent responses.
- [x] Write conflicting-key reuse with a changed normalized payload; expect `409 IDEMPOTENCY_CONFLICT` with unchanged object/audit counts.
- [x] Canonicalize validated payload field ordering before hashing. Bind kind, subject, tenant, entity, and normalized values. Acquire a transaction advisory lock derived from the command identity before receipt lookup; use receipt uniqueness as a second defense.
- [x] Within one `withScope` transaction, check receipt; execute insertion; append audit; persist exact stable response. Roll back everything if any step fails. Define retry handling for database serialization/deadlock errors with bounded attempts; never retry arbitrary external effects.
- [x] Write audit-failure injection: cause the audit insert to throw inside the transaction and prove business record and receipt are absent afterward.
- [x] For edits, require action grant and expected revision, append before/after revisions, and reject stale updates without new audit. P1A edit does not need automatic retry on revision conflict.
- [x] Run concurrency/rollback tests on PostgreSQL. Verify grants again on retry; possessing an old receipt key does not grant access after permission changes.

Reference concurrency expectation:

```ts
const [first, retry] = await Promise.all([
  createRecord(pool, tenantAWriter, request),
  createRecord(pool, tenantAWriter, request),
]);
assert.deepEqual(first, retry);
assert.equal(await countScopedRows('customer', tenantAWriter), 1);
```

Define `countScopedRows` in the test database helper using the fixed allowed table names and `withScope`; it must not issue an owner-level count as a substitute for the visible runtime result.

## Task 6 â€” local API with injected auth and safe errors

**Files:** HTTP app/schemas, server/config, `tests/http.test.ts`.

**Consumes:** `Authenticator`, command functions, scoped read repository. **Produces:** `createApp({pool, authenticate})`, authenticated record routes and readiness status.

- [x] Write injected HTTP tests: no authorizationâ†’401; reader createâ†’403; unknown/inaccessible IDâ†’404; valid createâ†’201; identical retryâ†’200 with same body; conflicting keyâ†’409; stale `If-Match`â†’409; invalid bodyâ†’400/422 by documented contract.
- [x] Register strict routes for `customers|properties|jobs`. Parse UUID and quoted/unquoted integer revision consistently; require a positive integer revision on edit. Set JSON content type and body size limit 256 KiB.
- [x] Resolve authentication before opening a scoped DB transaction. Recheck relevant action grant before commands and current branch scope before job results. No trust in URL/body scope values.
- [x] Add liveness and readiness routes without tenant details. Bind standalone development server to loopback. Refuse startup if database configuration or real authenticator adapter is absent; tests use `createApp` injection and do not require this standalone server.
- [x] Normalize SQL constraint/transaction errors to public error codes without SQL/credential disclosure. Add request IDs and redacted logs. Close server/pool on shutdown.
- [x] Use Fastify injection for route tests plus one actual loopback smoke check when the environment permits; record sandbox restrictions separately from application failures.

## Task 7 â€” recovery rehearsal, regression, and slice handoff

**Files:** development export/restore scripts, README, `tests/recovery.test.ts`, rollout status/backlog/evidence.

**Consumes:** verified fixture data and command receipts. **Produces:** signed manifest/checksum, isolated restore evidence, P1A handoff record.

- [x] Create a deterministic scoped export manifest with object IDs, row counts, revision populations, command receipt IDs, audit counts, and file SHA-256. Exclude secrets and source-owner connection strings.
- [x] Create synthetic records; shut down app/pool; reopen and verify the same IDs/revisions. This proves persistence across application restart, not disaster recovery.
- [x] Perform a separate database dump/restore rehearsal into an explicitly identified empty isolated target using approved PostgreSQL tooling. Refuse production targets and never drop/replace an inferred database. Record tool version, source/target identity, cutoff, and elapsed time with credentials redacted.
- [x] Compare manifest identities/counts/hashes after restore. Replay an accepted create key and prove it returns the same record without new audit or duplicate object. Record that no external effect existed to resend.
- [x] Run the new package's full PostgreSQL suite; root `npm test`; backend tests with loopback access where needed; root `npm run build`. Do not rerun vendor investigations or modify raw evidence for this slice.
- [x] Update each atomic story with actual implementation revision/test evidence. Leave P1B/P1C/P1D and full Phase 1 unreleased. Mark restore/performance/security claims only to the tested boundary.
- [x] Present the implemented slice, remaining gaps, exact runtime/setup requirements, and P1B design proposal. No real-data rollout until Phase 1 is complete and accepted.

## Slice acceptance checklist

- [x] Dedicated database/runtime roles are identified and isolated.
- [x] All P1A atomic backlog stories have implementation and verification evidence.
- [x] RLS, composite references, branch grants and connection reuse tests pass.
- [x] Concurrent create, changed-key reuse, stale edit and rollback tests pass.
- [x] Missing real authenticator fails closed in normal startup.
- [x] Persistence restart and isolated restore/replay checks pass.
- [x] Existing accounting/calculation suites and static build remain passing.
- [x] No live QuickBooks/AccuLynx mutation or production deployment occurred.
- [x] Sponsor reviews the delivered result; Phase 1 remains open for identity/files/UI.

## Execution handoff

Recommend direct implementation in this chat because tasks depend on a small shared context/transaction contract and the first database environment still requires setup. The sponsor approved this plan and direct execution with “Okay proceed.” Implementation and synthetic verification are complete; see ../../rollout/phase1a-verification.json. Review method does not change the database and business release gates.
