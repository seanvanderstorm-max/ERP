# Phase 1C — private documents and coherent recovery

October 17, 2026. Implemented and verified in synthetic development. External identity-provider acceptance, actual malware scanner acceptance, retention policy and protected UI remain open gates.

## Delivered behavior

Documents belong to a canonical job in one tenant/entity. Each upload creates an immutable version with filename, media type, byte length, SHA-256, creator, timestamp and scanner state. A stable document ID links versions. New versions and retirement require the current positive If-Match revision. Old versions retain their original content and metadata.

The first private content adapter uses PostgreSQL bytea. Content, version metadata, idempotency receipt and audit commit in one transaction; a failed or interrupted write rolls them all back. There are no filename-derived paths, public objects or loose staging files to clean up. The typed content-store seam is transaction-aware; a future remote object-store adapter needs a separately verified staging, commit and recovery contract. This implementation does not claim interchangeable remote storage or production storage sizing.

Explicit `documents:read`, `documents:upload` and `documents:delete` grants also require current job read access and an active authorized branch. Every list, version lookup, content download, upload retry and retirement checks that access. Archived jobs remain readable but accept no new uploads. Forced tenant/entity RLS and composite foreign keys protect document tables; as in P1A, database runtime credentials belong only to the trusted backend, not end users.

Uploads accept 1 byte through 5 MiB, binary transport, and matching supported signatures/extensions for PDF, PNG or JPEG. Safe ASCII attachment names are at most 160 characters and reject path separators, traversal sequences and control characters. These checks are not complete file parsing or malware scanning.

Standalone startup has no configured scanner. Uploads therefore remain quarantined and cannot download. Only a trusted server-injected scanner can return a clean verdict; unavailable, invalid or timed-out scanning stays quarantined. Rejected content also cannot download. Scanner calls have a five-second acceptance deadline and receive a copy of the validated bytes. The controlled scanner used in tests is exclusively a test adapter; it is not malware detection. There is no user-facing endpoint to mark a file clean and no default clean fallback. Existing quarantined versions are immutable: rescanning/release workers are future work, rather than a hidden permission bypass.

Approved downloads recheck authorization and content length/hash, append audit, and return an attachment with no-store, nosniff and a restrictive content-security policy. No public or reusable download URL is issued. Download audit records approved retrieval, not confirmation that the receiving browser saved every byte.

Retirement hides a document and all its versions from ordinary retrieval and blocks retry replay. It retains bytes, history and audit indefinitely in this development slice. No permanent purge, automatic retention period, legal-hold policy or restore-from-retirement endpoint has been implemented. Those require a separate accepted lifecycle policy.

## API contract

Base: `/v1/jobs/:jobId/documents`.

| Method and path | Behavior |
|---|---|
| GET base | List active document IDs and current revisions |
| POST base | Create a document and its first immutable version |
| GET base/:documentId/versions | List version metadata and scan status |
| POST base/:documentId/versions | Append a version with If-Match |
| GET base/:documentId/versions/:versionId/content | Download an approved version as an attachment |
| DELETE base/:documentId | Retire with If-Match, retaining content/history |

List routes use bounded `limit` and `afterId` pagination. Binary uploads require `Content-Type: application/octet-stream`, `X-Document-Name`, `X-Document-Type` and `Idempotency-Key`. A new accepted upload returns 201, including quarantined/rejected metadata; 201 does not mean scan approval. An identical authorized retry returns the original response with 200. A changed request under the same key returns 409. Replay remains subject to current job visibility, grants and retirement status.

Cookie-backed requests use the P1B session and CSRF boundary. Authentication and CSRF checks run before buffering the upload body. No tenant, branch or action grant is accepted from an upload header or body. The operator provisioning allowlist now includes the document actions and separate `documents:export`; it does not automatically assign them to existing users.

## Coherent recovery

The synthetic recovery helper opens a repeatable-read transaction, exports its PostgreSQL snapshot, calculates record and document manifests within it, and passes that same snapshot to pg_dump. Document manifests cover active and retired metadata, versions, receipts, audit and actual content checksums/lengths. Unreferenced objects and missing/corrupt bytes fail verification. Content is checked one bounded object at a time.

The backup/verification context must have `records:export`, `documents:export` and every entity branch. This is a trusted synthetic recovery operation, not a public file-export endpoint. Whole-schema backup includes the synthetic database population; the reported manifests verify the selected entity fixture, not an independently proven commercial tenant-restore product.

The restore target remains restricted by exact database name, owner, loopback location and synthetic marker. Source manifests and archive creation succeed before the helper replaces the target schema. Restored sessions and login attempts are cleared. Restored record and document manifests must match, and the existing accepted business command and document upload receipts replay without duplicate effects. The test downloads restored bytes and compares them with the original; it also injects source corruption and confirms rejection. The source session remains unchanged.

Production backup encryption, offsite storage, disaster-scale RPO/RTO, encryption/key management and operational scanner deployment remain unverified. Local evidence does not imply those controls exist.

## Evidence and next phase

[Verification JSON](phase1c-verification.json) and [execution ledger](PHASE-1C-EXECUTION-LEDGER.md) map the implementation to fresh tests. Tests include independent company/entity/branch denials, actual cookie/CSRF requests, separate-connection concurrency, changed-key and stale-revision conflicts, invalid and oversized content, interrupted-write rollback, scanner outage/quarantine/rejection, immutable runtime privileges, attachment headers, retirement and coherent recovery.

The RoofUs browser preview remains synthetic and unchanged by this backend phase. [Phase 1D](PHASE-1D-NEXT-SLICE.md) connects that design to authenticated canonical records and private documents. Actual identity/scanner acceptance and pilot business-policy decisions remain required before real-data release.

Implementation references: [Fastify bounded content parsers](https://fastify.dev/docs/latest/Reference/ContentTypeParser/), [PostgreSQL binary data](https://www.postgresql.org/docs/current/datatype-binary.html), [PostgreSQL pg_dump snapshots](https://www.postgresql.org/docs/current/app-pgdump.html).
