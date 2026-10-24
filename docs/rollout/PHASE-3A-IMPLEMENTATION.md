# Phase 3A — takeoff intake and reviewed quantities

October 18, 2026. Implemented for local synthetic development. Not production released; prior identity/scanner, company, provider, legal and pilot acceptance gates remain open.

## Delivered workflow

The protected **Takeoffs** workspace creates a package against one canonical job, its property/customer/branch, and a specific retained private job document version. Job documents continue to be uploaded through **Jobs → Open job → Documents**. PDFs, PNGs and JPEGs can be referenced. Files are not parsed into geometry in this slice.

Every input revision freezes document/version identity, original filename, media type, byte count, SHA-256, scanner verdict/engine, user-declared page/source locator, scale multiplier, scale explanation, package limitations and stable quantity rows. Source locators are explicitly unverified; RoofUs does not infer a PDF page count, drawing scale, pitch, dimensions or field verification.

1. **Intake:** retain structured manual quantities or declared rectangle/triangle dimensions. Quarantined sources may be retained as intake so failed gates remain explainable.
2. **Process:** lock the current package and job, confirm current document version and retained bytes/hash, require scanner-clean supported media, then run bounded arithmetic. Durable state becomes `review_ready` or `failed`; failure produces no quantities.
3. **Review:** a different permitted user reviews the exact result hash, source, assumptions, confidence and limitations. A title-only or no-op revision preserves the actual input preparer. Processing by a colleague does not transfer authorship.
4. **Handoff:** a reviewed current package can download a JSON artifact with source and result hashes, assumptions, independent reviewer and separate base/waste-inclusive quantities. The artifact requires explicit estimator selection; this phase does not import/reprice estimate lines.
5. **Revise:** explicitly select source/input changes. New intake clears results and review, retains all prior snapshots and requires processing/review again. A new upload, retirement or archived job blocks current use. Historical records remain readable as evidence.

The preview has no configured production scanner. Uploaded bytes therefore remain quarantined by default. Demonstrated clean-source processing uses an explicitly controlled synthetic scanner in isolated tests, not a bypass in the user preview. A real scanner deployment is required for live use. Source content uses the existing transactional PostgreSQL private store; external object-store processing needs its own accepted contract.

## Arithmetic contract

Use positive plain decimal strings with at most six places, capped at 1,000,000 for input quantities, dimensions and scale. Waste is explicit, 0–100%. Each row requires a method, compatible unit, low/medium/high confidence and written limitations. Up to 100 unique stable rows are supported.

Manual quantities accept `ft`, `in`, `m`, `sqft`, `m2`, roofing `square` (100 sqft), and `count`. They already represent declared real-world units; geometry scale does not apply. Rectangle and triangle inputs accept linear `ft`, `in` or `m`; scale multiplies each dimension, hence area uses scale squared. Triangle area divides the rectangle area by two. Canonical output is feet, square feet or count.

Calculations use exact BigInt rational arithmetic, including the exact international foot conversion (0.3048 m). Base and waste-inclusive results are rounded independently, half-up, to six places only at the final row result. Waste is computed on the unrounded base. Reject a rounded-zero result and outputs above one billion. No unsupported slope adjustment or geometry reconstruction is implied. All rows retain `fieldVerified:false`.

For example, a declared 40 × 25 ft rectangle gives 1,000 sqft base and 1,100 sqft with 10% waste. Scale 2 gives 4,000 sqft base, not 2,000. A 3.048 × 3.048 m rectangle gives exactly 100 sqft. Converting a 12.5-square manual quantity gives 1,250 sqft regardless of geometry scale.

## API and persistence

Migration `011_takeoff_intake.sql` adds `takeoff`, `takeoff_version` and `takeoff_receipt`; all three force tenant/entity RLS. Composite foreign keys pin canonical job lineage. Runtime cannot delete takeoffs or update/delete history/receipts. Readiness now checks 40 forced-RLS tables and the additional append-only permissions. Applied migration files were not changed.

Routes: `GET /v1/takeoffs`, `GET /v1/takeoffs/:id`, `GET /v1/takeoffs/:id/versions`, `GET /v1/takeoffs/:id/handoff`; `POST /v1/takeoffs` and `POST /v1/takeoffs/:id/{process,review,revise}`. List/history pagination, strict fields, revisions and stable command keys follow existing conventions. Mutations require `Idempotency-Key`; existing-record commands also require `If-Match`.

All reads require `takeoffs:read`, `jobs:read`, `documents:read` and `properties:read`. Actions add `takeoffs:create`, `takeoffs:update` (revise), `takeoffs:process`, `takeoffs:review` or `takeoffs:export` (handoff/manifest). Current branch visibility and active branch are checked before reads and receipt replay. Browser components check all read dependencies before requesting private data.

Each successful command, including a failed processing outcome, atomically writes a new version, actor/request/reason, snapshot hash and matching receipt. Identical retry confirms the original response; changed input with the same key conflicts. Optimistic revisions reject stale edits. Row/advisory locks serialize races; deadlock/serialization retries are bounded. Inputs and responses are held in memory only in the browser, with matching-command retries after uncertain responses.

Preflight and calculation run synchronously inside one transaction, bounded to 100 rows. There is no external extraction task, background lease or hidden processing retry. Up to three committed processing attempts are allowed per explicitly revised intake. A crash rolls the whole command back; a lost response replays its receipt. No additional queue/worker is needed for this limited arithmetic boundary.

## Recovery and preservation

Takeoff manifests validate retained source metadata and bytes, result recalculation, snapshot hashes, contiguous versions, latest-current equality and matching receipts. They are captured with all prior domain manifests and `pg_dump` under the same exported repeatable-read snapshot. The isolated restore test reproduces reviewed quantities and handoff, confirms old command replay, and continues invalidating restored identity sessions and recipient links.

The preserving preview launcher applies additive migrations only. A before/after digest covers every existing canonical, document/content/audit, CRM, inspection, estimate, proposal, delivery/provider and contract/conversion row. Tests use the separately marked test database; preview fixture resets remain forbidden. Accounting stays at `/demo` and the prior operational workspaces remain available.

## Verification and remaining gates

See `phase3a-verification.json`, browser, restore, preview-preservation, preview-login and public-build reports for fresh results. Independent review identified a stale job-state race during lock acquisition; the fix re-reads the job under lock, and a two-transaction test proves an archived job cannot produce quantities. Handoff export also locks the package to serialize explicit revisions.

No real customer data, production deployment, live provider call, legally binding signature, purchase order or financial posting was created. Production scanner/storage, field measurement validation, supported geometry evaluation, company review authority and full pilot acceptance remain open. Phase 3A completes this foundation only; full master-plan Phase 3 remains in progress.
