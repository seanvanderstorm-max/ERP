# Phase 1C execution ledger

October 17, 2026. User authorized beginning the next phase under the existing private-documents and recovery scope. Execution remains inline in the current checkout using the established code-work, executing-plans and test-first workflow.

## Implementation contract

1. Demonstrate missing private document HTTP behavior with a failing test.
2. Add scoped document, immutable version, private content, receipt and audit tables in an ordered migration.
3. Implement bounded binary upload, signature/filename checks, quarantine, immutable versions, current job/branch authorization, idempotency and safe downloads.
4. Add explicit retirement with revision checks and retained history. Do not physically delete content without an approved retention policy.
5. Extend coherent dump/restore to actual document bytes/checksums and audit. Detect missing/corrupt content and retain P1B session invalidation.
6. Verify integration, adversarial failures, concurrency/rollback, recovery and existing regressions; obtain a fresh read-only review and record gates.

## Rulings

- Private content uses PostgreSQL bytea in the first storage adapter. Bytes, versions, receipts and audit share one atomic database transaction and one coherent backup. There are no user-controlled paths, public objects, filesystem orphans or separate object-storage cutover to coordinate. A typed content-store seam allows later adapters; remote storage will require its own commit/recovery design.
- Uploads are application/octet-stream, maximum 5 MiB per file, with explicit filename/type headers. The supported signature checks cover PDF, PNG and JPEG. They are not malware scanning or complete format validation.
- Every upload is quarantined until an explicit trusted scanner verdict. No scanner is configured by default. Tests alone inject a controlled scanner; no synthetic clean verdict is used by standalone production code.
- Document grant actions are read, upload and delete. All additionally require current job read access and an active authorized branch. Archived jobs remain readable; new uploads/versions are refused. Retirement hides the document and all versions from ordinary access, retains bytes/audit indefinitely, and requires a current If-Match revision.
- Names are safe ASCII attachment names, never storage keys. Every download is an authenticated, checksum-verified attachment; no reusable public/signed URL is issued.
- P1D protected browser UI and actual external identity/scanner/provider acceptance remain separate. No deployment, external storage account, paid scanner, live uploads or production retention policy is implied.

## Evidence

- RED: private job-document list returned 404 where anonymous access needed a 401 before body handling.
- GREEN: authenticated/scoped routes, binary contract, default quarantine, transactional versions/receipts/audit and retained retirement passed.
- Added separate-connection initial retry and append races, scanner outage, corrupted download, inactive branch and archived-job checks. Cookie-backed CSRF and revoked file grants were exercised through the P1B protocol test.
- RED: recovery reported no document verification. GREEN: one exported snapshot now governs source manifests and pg_dump; restored metadata/hash/audit match and restored bytes download unchanged. Source corruption is rejected and the synthetic fixture is repaired afterward. Restored sessions are cleared and original source sessions preserved.
- Fresh integrated evidence: 17/17 API tests, 22/22 ledger tests, API TypeScript build and root React production build passed.
- Independent read-only review found no important correctness/security findings. No credentials or shared fixtures were accessed by the reviewer.
- No external scanner/provider configured, paid storage, deployment, live uploads, messages or payments. UI remains synthetic pending P1D.
- [Delivery](PHASE-1C-IMPLEMENTATION.md), [verification](phase1c-verification.json), [restore evidence](phase1c-restore-verification.json), [next P1D slice](PHASE-1D-NEXT-SLICE.md).

