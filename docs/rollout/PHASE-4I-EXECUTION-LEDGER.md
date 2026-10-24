# Phase 4I execution ledger

Implemented in local synthetic development for the US/Texas pilot. QuickBooks remains the authoritative accounting system until an accepted migration or integration. Existing AccuLynx workflows and Sage 50 accounting depth remain planning references.

## Delivered workflow

**Accounting handoff** adds three protected workspaces: matching policies, allocation matching and prepared packages. Policies declare controller authority, effective date, explicit quantity units and component tolerances with private evidence. No company tolerance is silently inferred.

Matching pins the exact accepted cost allocation, underlying source and policy versions. Explicit bindings reconcile actual usable accepted receipt quantities against authorized purchase lines. Effective bindings reserve receipt capacity across matches, including pending corrections; concurrent commands cannot reuse that capacity. Credit evidence retains its direction and separate return/request/authorization/dispatch/receipt/resolution facts. A supplier promise does not settle a credit. Case-only operational references retain their parent receipt and proof.

Checks distinguish quantity, base price, tax, freight, discount, delivery discrepancy and timing differences. Each permitted exception requires its own reason, private proof and independent exception authority. Hard failures such as stale source versions, unsupported policy units, changed proof or exhausted receipt capacity cannot be waived. Current receipt, case, replacement receipt, field and completion evidence is checked again during review and preparation.

Packages select exact independently accepted matches, require proposed account mappings for every allocation line, and retain a declared accounting date and unique job reference. Acceptance prepares evidence for controller review. Accepted package membership and references remain frozen through corrections; duplicate claims are prevented across packages. Pending corrections keep effective reservations and disable prepared export. Discard restores the independently accepted evidence.

Private JSON download rechecks current source state, proof, receipt capacity and matching basis under the shared mutation lock. Its status is `prepared_only`, external release is false, ledger status is unconnected and mappings remain proposed/unvalidated. This is not an AP bill, journal, supplier settlement or QuickBooks transfer.

## Persistence and access

Migration 024 adds handoff_record, handoff_version and handoff_command with forced tenant/entity RLS: 76 scoped runtime tables. Root changes, immutable versions and command receipts commit atomically. Current member and branch grants, CSRF, exact revision/hash, separate preparer/reviewer, stable idempotency and private current clean evidence apply to commands and replay.

GET /v1/accounting-handoff, /sources?jobId, /:id, /:id/versions and /:id/checks expose scoped state and separate current checks from immutable history. GET /:id/prepared additionally requires export authority and current accepted preparation. Create/PATCH and submit/accept/reject/revise/discard/void use session CSRF, Idempotency-Key and existing-record If-Match. Grants: handoff:read/write/submit/review/review-exceptions/void/export plus existing operational/source/document reads.

Coherent export and restore validate roots, immutable histories, command receipts, effective pending evidence, pinned operational versions and actual private bytes. Matching calculations, capacity and package mappings are reproduced from the retained evidence. A real dump/restore check verifies exact replay and independent acceptance of the restored correction.

## Verification evidence

See [verification summary](phase4i-verification.json), [Chrome workflow](phase4i-browser-verification.json), [restore](phase4i-restore-verification.json), [preview preservation](phase4i-preview-preservation.json), [preview login](phase4i-preview-login.json) and [public build scan](phase4i-public-build-scan.json). The isolated Chrome runner uses the dedicated test database on port 8788; it cannot reset the preserved preview database.

Independent read-only review found missing proof freshness, resolved-case loading, case-only credit lineage and receipt version selection issues. These were corrected and covered; the final reviewer found no remaining high-impact findings. A browser assertion was updated to wait for the server-confirmed correction before checking download availability.

The preserved preview is http://127.0.0.1:8787/workspace, synthetic admin/admin. No matching policies, matches or packages are inserted there. Existing business/private/audit bytes are compared before and after the additive migration. Prior workspaces and accounting at /demo remain available.

## Remaining gates

No AP, GL, payment, inventory, payroll, canonical job-state, supplier messaging or QuickBooks effect is activated. Real identity/scanner, company authority and accounting policies, exact QuickBooks edition/access, provider qualification and full pilot acceptance remain open. Full Phase 4 remains unreleased. Next proposed slice: [Phase 5A financial authority, chart and period foundation](PHASE-5A-NEXT-SLICE.md).

Final verification: **260 API + 28 application tests = 288 passing tests**, including 17 handoff checks; eight Chrome workflow groups; UI/API builds; 76 forced-RLS tables; coherent restore/replay; unchanged preview hashes; retained accounting and 49-file public output scan. Full Phase 4 remains unreleased.
