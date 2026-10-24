# Phase 4A — vendors and purchase-order preparation

October 18, 2026. Sponsor instruction: continue the phased rollout, using judgment for reversible engineering decisions. This slice implements the approved next-slice description. Development acceptance is distinct from production release or purchasing authority.

## Delivered behavior

- Branch-scoped durable vendors: identity, contact information, supplier address, explicit terms, active/inactive state and retained revisions. Vendor changes never rewrite prior purchase evidence.
- Purchase drafts explicitly select current canonical job, active vendor revision and currently approved estimate revision. Job and estimate must have matching branch, customer and property. Archived jobs and unavailable customer/property records are rejected.
- Material-only line selection retains approved base quantity, unit, waste, exact effective quantity, unit cost, extended cost, quantity basis, assumptions, quote/date provenance and any existing takeoff binding. Phase 4A uses the approved estimate costs; quantity overrides, packaging conversions, supplier SKU mappings and quote variance decisions are later work.
- Explicit delivery destination, needed-by date, integer-cent purchase tax and charges, and a required assumptions/reason field. These are operator assertions; no Texas tax determination or inherited customer-sales tax rule is introduced.
- Exact integer arithmetic: quantity and waste preserve ten decimal places; extended material cents reconcile to the approved estimate calculation; purchase tax and charges are separate. There is no binary floating-point accounting arithmetic.
- Draft → internal review → prepared. A different permitted user acknowledges the exact submitted snapshot hash. No-op saves preserve the original preparer. Review and prepared versions cannot be edited; explicit rejection/revision creates a new draft revision.
- Current job, vendor, estimate, customer and property evidence is checked again at submission and preparation. Stale sources require an explicit draft update using current selected revisions. Historical prepared versions retain their original evidence.
- Stable idempotency receipts, current permission checks on replay, optimistic revisions, transactional row locking and bounded deadlock/serialization retries. Failed operations roll back record, history and receipt together.
- Protected Purchasing navigation, vendor/draft creation and editing, source selectors, line selection, exact totals, review, history, search and mobile layout. Private records remain in memory. An uncertain response locks the form and retries the same command identity.

## Boundaries and interfaces

`GET /v1/purchasing/vendors`, `GET /v1/purchasing/orders`, `GET /:id`, and `GET /:id/versions` use bounded cursor pagination. Vendor POST/PATCH commands save explicit revisions. Order POST/PATCH commands support create, update, submit, prepare, reject and revise. Mutations require `Idempotency-Key`; existing records require a positive `If-Match` revision. Provider-backed cookie authentication and CSRF controls apply unchanged.

Read access requires purchasing, job, estimate, inspection, customer and property read grants. Commands add manage-vendors, write, submit or prepare grants. Export adds purchasing:export. Read scope and command replay recheck branch access; disabled branches are unavailable.

Migration 016 adds three forced-RLS tables: purchase_record, purchase_version and purchase_receipt. Entity/tenant policy, relationship constraints, branch checks and restricted runtime grants apply. Runtime cannot update/delete immutable versions or receipts. Readiness now validates 50 scoped tables and the new immutable-table privileges. Existing migrations and prior records are retained.

Purchasing manifests reproduce every retained calculation, approved estimate/version and vendor/version link, contiguous version history, snapshot hashes and one receipt per version. They participate in the same exported database snapshot as the PostgreSQL dump; isolated recovery compares source/restored manifests and preserves command replay.

No supplier issuance endpoint, purchasing external adapter or financial mutation is introduced. Prepared drafts are internal preparation, not accepted supplier orders, reservations or financial commitments. No supplier communication, inventory movement, AP/GL entry, QuickBooks synchronization or external provider activation occurred.

## Verification

- All 124 API regression tests and 28 root tests passed (152 total); all eight focused purchasing tests passed again after stronger malformed-input and injected-history-failure assertions. UI and API builds passed. Browser workflow passed eight groups with no page errors.\n- Focused API tests cover workflow, source mismatch, missing grants, other tenant/branch, stale revision/vendor/job/customer, exact quantities/cents, frozen edits, independent review, snapshot acknowledgment, no-op authorship, idempotent replay, competing commands, immutable-history permissions, forced history-failure rollback and corruption detection.
- A real isolated PostgreSQL dump/restore carries a prepared purchase and vendor through recovery, compares manifests and replays the preparation receipt without a duplicate change.
- Browser workflow covers creation, deliberately lost save response, locked retry, one retained draft, exact $1,215.75 numerical fixture, escaped text, independent reviewer, explicit revision, mobile overflow, CSRF and signed-out denials. All fixture inserts are in roof_phase2a_test; preview fixture resets remain prohibited.
- Preview checks confirm admin login, Purchasing/forms, prior workspaces, readiness, logout and sample accounting. A before/after hash comparison includes prior canonical, document, CRM, inspection, estimate, proposal, delivery, contract, takeoff, processing and extraction ledgers. The check saves no business records.
- Public-build scan excludes private environment, adapter keys, fixture text, internal rollout documents and source routes. Screenshots retain the existing RoofUs design.
- Fresh independent review identified inspection-read permission parity and no-op preparer attribution issues. Both were fixed, regression-covered and rechecked; no remaining findings were reported.

Fresh machine-readable results: [verification](phase4a-verification.json), [purchase recovery](phase4a-restore-verification.json), [browser workflow](phase4a-browser-verification.json), [preview](phase4a-preview-login.json), [preservation](phase4a-preview-preservation.json), [public build scan](phase4a-public-build-scan.json).

## Remaining rollout work

Production identity/scanner, business purchasing authority, Texas tax treatment, supplier acceptance/issuance and pilot approval remain open. Provider qualification and real-source accuracy work deferred in P3F remains deferred. The next proposed slice is [Phase 4B](PHASE-4B-NEXT-SLICE.md).
