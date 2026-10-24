# Phase 4G execution ledger

Implemented October 18, 2026 for the US/Texas pilot. QuickBooks and AccuLynx remain the existing-system context; accounting depth continues to use Sage 50 as a benchmark. This delivery is synthetic development, with no production rollout or external integration activation.

## Delivered behavior

The protected **Progress & closeout** navigation opens Production progress, Punch lists and Closeout reviews. Each has searchable state-filtered records, editable drafts, independent review, immutable version inspection and private job evidence. Draft source refresh is explicit. Current context checks are separate from historical inspection so changed live context does not hide accepted evidence.

Progress requires an exact approved plan version and accepted daily sources from that plan/job. Every approved work package appears once. Exact decimal calculations retain like-unit observed totals and expose other units separately. Users declare target, reviewed quantity, status and measured basis with proof. Completion requires a positive target equal to the reviewed quantity; observations alone never create a completion percentage. New approved scope can be selected when revising within the same canonical plan. Original accepted progress remains effective during corrections.

Punch items retain a stable accepted reference, location, active branch owner, severity, status, actual description, original daily blocker identities, resolution and private proof. An independent reviewer accepts resolved items. Referenced daily-version changes invalidate prior resolution coverage for closeout. Open safety/access cannot be excused through commercial or delivery exceptions.

Closeout selects accepted progress and pins all current relevant progress/punch roots, plans, accepted daily facts, receipts/cases, commercial context, explicit criteria, documents and exceptions. Current scope, complete work-package review, once-only coverage of daily evidence, stable reviewed sources and safety/access clearance are mandatory. Unapproved production drafts must be resolved through independent production review. Pending receipt/case corrections cannot be waived as delivery discrepancies. Commercial, delivery, other noncritical items and individual criteria may have separately evidenced exceptions. A different permitted reviewer must acknowledge the exact submitted hash with exception authority when required.

## Persistence and authority

Migration 022 adds completion_record, completion_version and completion_command. All three enforce tenant/entity RLS, bringing runtime scope checks to 70 tables. Current membership and branch grants apply to commands and replay. Root revisions, immutable hashes, exact command response replay, unique progress-per-plan/punch-reference/closeout-per-job constraints and atomic writes protect concurrent edits and duplicates. Current document versions must be clean before review.

Completion, production, field, receipt and delivery-case mutation admission uses the shared entity scheduler lock where source snapshots overlap. Existing receipt/case row locks remain. This prevents first acceptance of omitted receipt/case sources from racing closeout snapshot review. Bounded database deadlock/serialization retries remain in place.

Routes: GET /v1/completion, /sources?jobId, /:id, /:id/versions, /:id/checks; POST create and /:id/{submit,accept,reject,revise,discard,void}; PATCH /:id. Writes require session/CSRF, Idempotency-Key and existing-record If-Match. Grants are completion:read/write/submit/review/review-exceptions/void/export, plus prior source reads.

## Recovery and verification

The coherent export/restore manifest includes roots, every immutable version and exact command receipts. It verifies original source history and actual private bytes, reproduces progress calculations and closeout checks from the full pinned source set, and retains accepted effective evidence during pending corrections. A restore test replays the original pending update once and independently accepts its replacement after restoration.

Evidence files: [test/build summary](phase4g-verification.json), [Chrome workflow](phase4g-browser-verification.json), [dump/restore](phase4g-restore-verification.json), [preview preservation](phase4g-preview-preservation.json), [preview login](phase4g-preview-login.json), [public build scan](phase4g-public-build-scan.json).

The isolated browser runner is services/roof-api/tests/browser/verify-completion.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase4g_synthetic and both development/test env files. It uses synthetic databases and port 8788. The preserving preview stays on 8787 with admin/admin, no business fixtures inserted and no fixture reset. Root accounting screens remain at /demo. Supplier adapter, spending assignments, production scanner and real-source provider qualification remain unconfigured/unaccepted.

Independent read-only review identified stale scope, pending delivery correction exceptions, source-admission serialization, scope-selector recovery and incomplete closeout draft manifest sources. These were corrected and rechecked; regression tests cover the affected scope/correction/draft-recovery behavior.

## Limits and next work

Operational acceptance does not change canonical job state, customer/legal acceptance, warranty, final billing, retainage, inventory, payable labor, payroll, job costs, GL or QuickBooks. No customer/supplier/crew notification is sent. Full Phase 4 and actual company/provider/pilot acceptance remain open. Next proposed development is [Phase 4H](PHASE-4H-NEXT-SLICE.md).

Final verification: **223 API tests + 28 application tests = 251 passing tests**, seven Chrome workflow groups, UI/API builds, 70 forced-RLS tables, coherent restore, preserved preview hashes and 47-file public output scan. Full Phase 4 remains unreleased.
