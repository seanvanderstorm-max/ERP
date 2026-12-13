# P12CU - Reject empty legacy pilot-history exports

**Released and independently verified: December 7, 2026.**

The offline pilot-history verifier now rejects empty legacy list-only exports as well as empty current-format exports. The browser regression selects a correctly checksummed empty legacy file and confirms that it is reported as having no decision entries rather than as a verified legacy checksum.

## Verification

- Web production build and API TypeScript build passed.
- Root client suite: 603 tests, 602 passed, 0 failed, 1 skipped.
- 18 local PostgreSQL 18.6 API tests passed.
- Signed-in Chromium passed the synthetic tenant lifecycle and control-operator workflow.
- Isolated PostgreSQL 16.15 staging passed 18 API tests with `fsync`, `full_page_writes`, and `synchronous_commit` enabled.
- Hosted checks confirmed the tested image and migration 174; unauthenticated control and workspace requests were denied, and `/workspace`, `/health`, and `/ready` returned 200.
- Hosted form catalogs matched: 36 field forms, 26 commercial forms, and 69 service-section forms.
- All test identities and records were synthetic. No production operator key, tenant, pilot, policy, entitlement, or company data was activated or changed.

## Scope limits

The offline pilot-history verifier now rejects empty legacy list-only exports as well as empty current-format exports. The browser regression selects a correctly checksummed empty legacy file and confirms that it is reported as having no decision entries rather than as a verified legacy checksum. Initial key enrollment remains a restricted database-owner action. All new enrollment requests still require synthetic test identities and private-key proof; no production operator identity was enrolled.
