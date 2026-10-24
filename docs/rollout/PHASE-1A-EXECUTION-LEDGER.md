# SDD ledger — plan: docs/superpowers/plans/2026-10-16-roof-phase-1a-foundation.md

October 16, 2026. Sponsor approved direct execution with “Okay proceed.”

Ruling: use the existing checkout on new unborn branch `codex/roof-phase-1a` — the repository has no commits and all existing project/research assets are untracked, so a linked worktree would not carry the approved starting material — no existing file is reset or staged.

Ruling: preserve this execution ledger under the rollout documents — skill helper scripts assume existing Git commits and a POSIX environment; those assumptions do not hold here — task evidence will identify file hashes and test runs rather than invented commit ranges.

Ruling: use a portable official PostgreSQL Windows archive in the workspace for synthetic development — no usable local runtime was established and no paid service is necessary — no service installation, PATH change, production credential, or cloud resource.

Pre-flight: Tasks 1/2 share schema and runtime-role setup; scope must be transaction-local and policies fail closed. Tasks 3/4 share input definitions and grants; all relationship edits require the same scope checks as creates. Tasks 4/5 share insert/update methods; mutations are called only inside the command transaction. Tasks 5/6 share stable response/error contracts; authentication and current grant checks precede replay. Task 7 preserves command receipts and role grants in recovery.

Task 1: complete — missing migration/config modules observed failing the initial TypeScript build; migration/runtimerole checks passed on real PostgreSQL 18.6. Archive retrieved over HTTPS from official EDB, SHA-256 E2246BA91D22345BC3D017586C09EDE52D9DF180B1EEB480F050445F1CAD84E2; executable is unsigned, not claimed independently vendor-signature-verified.
Task 2: complete — absent scope module observed red; pooled RLS, cross-tenant write, missing context, rollback and audit-denial tests passed using restricted runtime credentials.
Task 3: complete — missing auth/contracts modules observed red; strict input, unknown fields, branch/action denial and normalized payload tests passed.
Task 4: complete — missing repository observed red; relationships, duplicate number, branch visibility, stale revision, disabled parent, paging and application/pool restart passed.
Task 5: complete — missing command module observed red; eight competing creates, changed input, revoked grant, audit failure and retryable rollback passed.
Task 6: complete — missing HTTP module observed red; auth/schema/HTTP statuses, real loopback request, organization scope and fail-closed standalone startup passed.
Task 7: complete — 11 new package tests pass, including linked customer/property/job restore at edited revision two. Root accounting 22/22 and calculation backend 24/24 pass; static application build passes. Actual PostgreSQL stop/start preserved scoped manifest. No production effect. Final evidence is recorded in phase1a-verification.json.

Ruling: command API returns `{result,replayed}` internally, with the original stable `result` as the HTTP body — allows first 201 versus replay 200 without changing the response body — tests compare stable result, not the delivery-disposition flag.

Ruling: export uses a read-only repeatable-read transaction and requires explicit export grant plus every entity branch — audit/receipt records span the entity and cannot be safely exposed through partial branch filtering — a branch-limited user is denied rather than receiving hidden rows.

Regression: replay after reassignment initially failed its new denial test. Root cause was receipt return preceding current object visibility. Added a scoped current-object check; the test then passed. Repository retryable SQL errors preserve their original codes so bounded command retries can work.

Independent read-only review: no Critical/Important code defects reported. Findings were uppercase UUID HTTP mismatch, connectivity-only readiness, and recovery fixture depth. Regression tests reproduced uppercase rejection (400 versus 200) and incorrect empty-DB readiness (200 versus 503). Shared regex flags were made explicit; readiness now verifies scoped tables/RLS/runtime restrictions. Recovery now includes linked customer/property/job and revision-two edits. All final tests pass.

Additional hardening: runtime-only configuration requires no migration-owner secret; same-tenant/different-entity reads and writes are denied by tested RLS. Test-only identity remains outside production source. Local database will be stopped after final verification to avoid leaving an unsolicited background process.

Completion boundary: P1A is development-verified; sponsor review of the result and full Phase 1 acceptance are not inferred. P1B real login, P1C private files/operational recovery and P1D protected UI remain separate increments.

Handoff: linked-record database stop/start manifests match; the local PostgreSQL process was then stopped. Source-file hashes, 18 atomic story statuses, test totals and recovery evidence are in phase1a-verification.json. Finishing/merge operations are inapplicable to this unborn repository with no base commit; no merge, push, blanket staging or fabricated commit range was performed.
