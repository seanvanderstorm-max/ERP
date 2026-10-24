# Phase 4B — purchase authorization and controlled supplier issuance

October 18, 2026. Sponsor authorized continuing the phased plan. This slice adds the authorization and issuance foundation to Phase 4A's retained prepared purchases. Production release, live supplier access, actual spending policy and pilot acceptance remain separate gates.

## Implemented workflow

1. Prepare a purchase through Phase 4A's independent review. Its exact job, approved estimate, vendor, delivery, material quantities/costs, tax and charges remain retained.
2. A third permitted member, distinct from both the drafter (`preparedBy`) and preparation reviewer (`reviewedBy`), acknowledges the exact prepared snapshot hash. A current branch-specific USD spending assignment must cover the full purchase total. This is a per-order limit; period/aggregate approval budgets are not inferred.
3. Authorization retains that prepared version ID/revision/hash, full internal source snapshot, spending-assignment snapshot, authorizer, adapter descriptor, supplier-facing payload and stable transport identity. One authorization is permitted per prepared purchase revision. A cancelled authorization remains retained; new authorization requires an explicit new purchase revision and preparation.
4. An explicit enqueue command places the authorized payload in the durable outbox. Original authority and current sources are checked again. A separate assigned issuance worker claims a bounded lease, rechecks current sources/authority and persists the dispatch boundary before calling an adapter.
5. A lease is consumed durably before its external call. Duplicate execution of the same lease cannot submit again. Reclaimed or previously dispatched work uses lookup only under the original identity. A bounded abortable adapter call returns a strictly validated, authenticated receipt or an uncertain outcome.
6. A verified transport receipt distinguishes **sent** from **supplier acknowledged**. Sent orders can be checked later for acknowledgment through lookup, without resending. A timeout, malformed receipt, lost response or unobserved lookup remains uncertain. Any previously verified receipt remains retained while status is reconciled.
7. Local cancellation applies only before dispatch, for authorized/queued/blocked work. Once the dispatch boundary is crossed, the system cannot assert that supplier cancellation occurred. Original identity reconciliation and a later controlled supplier-change/cancellation workflow are required.

Active authorizations/issuances block Phase 4A revisions. A successfully cancelled undispatched authorization allows an explicit draft revision; it never deletes the original evidence. Sent, acknowledged or uncertain orders cannot be silently edited into different supplier instructions.

## Operator authority and activation

Human grants are `purchasing:authorize` and `purchasing:issue`, in addition to the existing source read grants. Worker authority is the separate `purchasing:issue-work` assignment. Live membership/grants and branches are rechecked using locked membership rows. Spending assignments are read-only to the runtime role; an application user cannot assign themselves a larger limit. Authorization keeps the exact policy row snapshot and rechecks it before submission.

This development slice permits explicit **synthetic** activation only inside marked isolated `roof_phase2a_test` and `roof_phase2a_restore` databases. Test-only fixtures provision clearly labeled per-order limits and a synthetic adapter. No ordinary startup, preserving-preview startup or production configuration constructs that adapter. Preview/production have no default spending policy or supplier connection. A future production activation needs a separately accepted provider integration and company authority process; ordinary preview admin grants do not constitute spending authority.

The provider-neutral adapter interface defines descriptor, abortable submit/lookup and receipt verification. Although its type anticipates live providers, the current activation gate rejects live adapters. Real supplier endpoints, API keys, terms, item/package mapping and supplier acceptance were not supplied or invented.

## Supplier document and evidence

The retained supplier payload contains the purchase reference/revision/hash, supplier identity and email, job number, delivery destination, needed-by date, selected material lines with exact quantities/unit costs/extended cents, explicit tax/charges and total. Internal inspection evidence, customer selling prices, markup and margin are excluded from that payload. Internal authorization retains its full source evidence separately.

Receipt validation binds provider, mode, original identity and payload hash, canonical timestamp, bounded reference, status and authenticated signature. An adapter verification failure cannot establish sent/acknowledged status. Fixture signatures are test-only; production authenticity is an unresolved provider contract, not an assumed capability.

## Durable storage and recovery

Migration 017 adds five forced-RLS tables: purchase_authority, purchase_issue, purchase_issue_event, purchase_issue_receipt and synthetic_purchase_effect. The issue row is the durable outbox and lease record. Immutable events record every state transition; immutable receipts bind human command identities to exact results. Runtime cannot change spending assignments, delete history, or rewrite synthetic supplier effects. Readiness validates 55 scoped tables, immutable-table privileges and the restricted policy/membership locking functions.

One stable identity is retained across uncertain outcomes, worker restarts and restored snapshots. The system never concludes that a timed-out send failed simply because lookup returned no result. It does not automatically submit again when the original outcome is unknown. A crash after the dispatch boundary but before an actual call can consequently require manual provider reconciliation; this conservative outcome avoids inventing delivery or issuing a second order.

Supplier manifests reproduce the prepared version and payload, retain authority and adapter evidence, validate contiguous hashed events and human receipts, and include synthetic effects. They participate in the same exported PostgreSQL snapshot used by the dump. Restored manifests are compared before recovery events are appended.

**All pending restored states are fenced**, including authorized or queued snapshots that still said `dispatched=false`. The source may have dispatched after that backup. Recovery therefore marks those identities uncertain and lookup-only; it does not assume an old snapshot proves no supplier effect. Retained effects in disabled branches are fenced through an internal tenant/entity/branch-scoped history read; normal public reads and worker access still deny disabled branches. Receipts and original supplier identities remain intact.

A snapshot cannot contain post-backup orders that did not yet exist. Real deployment still requires accepted RPO/RTO, supplier-side reconciliation and issuance continuity procedures before resumed live purchasing. This slice does not enable production issuance.

## Protected interface

Purchasing now shows configuration availability, spending assignments, exact prepared-version authorization, explicit queue/cancel/reconcile actions, sent/acknowledged/uncertain status, payload hashes, transport identity and immutable issuance history. A lost command response locks the form and retries its original key. Source data remains server-owned; private records are not persisted in browser storage. Desktop/mobile design and existing accounting navigation are retained.

Read endpoints:

- `GET /v1/purchasing/issuance-settings`
- `GET /v1/purchasing/orders/:id/issuances`
- `GET /v1/purchasing/issuances/:id`
- `GET /v1/purchasing/issuances/:id/events`

Human commands, all protected by authentication/CSRF, `Idempotency-Key` and `If-Match`:

- `POST /v1/purchasing/orders/:id/authorize`
- `POST /v1/purchasing/issuances/:id/enqueue`
- `POST /v1/purchasing/issuances/:id/cancel`
- `POST /v1/purchasing/issuances/:id/reconcile`

`resolveIssueWorker`, `claimIssue`, `executeIssue` and `runIssue` are explicit worker SDK seams. There is no HTTP send bypass, background supplier worker in the preview, or automatic supplier activation.

## Verification and acceptance

Fresh verification passed: 139 API tests and 28 root tests (167 total), including 15 focused supplier-issuance tests. UI/API builds passed; the UI build contains 1,614 modules. Six browser workflow groups passed with no page errors or mobile overflow. The preserving preview is ready, prior-record hashes match and all 41 public build files passed the privacy scan.

Focused tests cover limits, exact snapshot authorization, distinct reviewer/authorizer, default-disabled activation, scope/replay, frozen edits, cancellation, member/policy revocation, signed receipts, abortable timeouts, sent-to-acknowledged progression, response loss, null lookup, real parallel PostgreSQL claims, duplicate execute, rollback of failed history writes and corruption detection. Real isolated dump/restore tests cover both an uncertain committed effect and an undispatched queued snapshot. A disabled-branch regression confirms recovery can fence history without reopening public access.

Browser evidence covers six workflow groups: explicit limits, lost authorization response/replay, lost supplier response, lookup acknowledgment with one supplier effect, mobile layout, and CSRF/logout denials. The synthetic supplier performs no external network call. Preserving-preview checks verify the default unconfigured gate, prior workspaces, accounting, readiness and unchanged prior records. A public-build scan excludes private keys/environment, test fixture text, internal rollout records and source routes.

Independent review identified restored pre-dispatch snapshots, preparation-reviewer separation and disabled-branch recovery issues. All three were fixed and regression-covered; the reviewer rechecked each correction and reported no remaining findings.

Evidence: [verification](phase4b-verification.json), [browser](phase4b-browser-verification.json), [uncertain-effect restore](phase4b-restore-verification.json), [queued-snapshot restore](phase4b-queued-restore-verification.json), [preview](phase4b-preview-login.json), [preservation](phase4b-preview-preservation.json), [public build scan](phase4b-public-build-scan.json).

## Effects and remaining gates

No live supplier call, real order, payment, inventory movement, payable, GL entry or QuickBooks synchronization occurred. Internal purchase state and supplier transport evidence create no financial posting. Tax/charges remain explicit operator assumptions. Live supplier cancellation, changes, receipts, item/package conversions, actual company spending administration and production release remain separate work. Provider-neutral identity and deferred P3F qualification/real-source accuracy gates remain unchanged.

Next proposed development: [Phase 4C — controlled material receipt and delivery discrepancies](PHASE-4C-NEXT-SLICE.md).
