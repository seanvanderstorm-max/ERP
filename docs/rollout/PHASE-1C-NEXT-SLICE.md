# Phase 1C — private documents and coherent recovery

October 16, 2026 proposal; implemented in synthetic development on October 17. See [delivery and remaining gates](PHASE-1C-IMPLEMENTATION.md), [execution ledger](PHASE-1C-EXECUTION-LEDGER.md), and [verification](phase1c-verification.json). No production storage/scanner claim.

Build tenant/entity/job-scoped document metadata and private content storage behind the authenticated API. Require explicit upload/read/delete grants, active job access, bounded uploads, checked file signatures/types, safe generated object keys, checksums, version lineage and durable audit. User filenames must never determine storage paths. Document bytes, storage keys and download URLs must not leak through public static files, cross-company requests or logging.

Use a provider-neutral private storage interface and isolated synthetic development storage. Stage uploads until validation completes, handle interrupted/duplicate requests and orphan cleanup, and define malware scanning/quarantine behavior before accepting live uploads. Do not claim a working scanner when none is connected. Specify retention and deletion behavior before destructive lifecycle operations.

Prove upload/download authorization with independent identities, wrong branch/entity denials, invalid and oversized files, traversal attempts, concurrent/repeated uploads, interrupted writes and immutable version retrieval. Downloads must be private, no-store and safe to render or attach. Short-lived download access must recheck authorization or have an explicitly tested expiration/revocation contract.

Extend backup/restore evidence to include document metadata, actual bytes, checksums and audit together; verify missing/corrupt content is detected and restored sessions remain invalidated. Preserve P1A command identity and replay rules. Record the selected storage/scanning deployment and unresolved retention decisions separately from local synthetic evidence.

P1D then integrates the RoofUs design with protected identity, canonical records and private documents. External provider acceptance, pilot users and Phase 0 business decisions remain required before the full Phase 1 live-data gate.
