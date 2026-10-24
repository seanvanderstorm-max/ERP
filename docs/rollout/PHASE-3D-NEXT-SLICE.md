# Phase 3D — durable takeoff processing jobs and recovery

Authorized scope, implemented and verified in synthetic development on October 18, 2026; not production released. See [implementation and evidence](PHASE-3D-IMPLEMENTATION.md). The paragraphs below retain the execution contract.

Introduce a provider-neutral durable processing job boundary for the supported takeoff engines. Pin exact takeoff input revision/hash, canonical scope and private source-document version/hash before work begins. Define queued, leased/processing, succeeded, failed and cancelled states with bounded attempts, lease expiry, safe recovery, stable processing identity and retained failure evidence.

Keep external work outside database transactions, then finalize atomically only if the pinned source/input generation and current authorization/state still permit that exact result. Changed input, retired/replaced files, archived jobs, cancelled work, stale leases and duplicate finalization must never publish a trusted result onto a newer takeoff revision. A worker crash or lost response must not duplicate results/history or silently generate quantities.

Provide controlled worker authority, explicit enqueue/retry/cancel operations, job status and failure/recovery UI. Preserve clean-source/scoped access, independent result review and explicit estimating rebind. Expose queue/processing/attempt timing and bounded throughput evidence for the actual supported engines without inventing a turnaround guarantee.

Use the existing tested geometry/manual arithmetic as the first real worker collaborator. No external extraction, PDF roof reconstruction, OCR or AI adapter is implied. Adding such an adapter requires separate supported-format/page/source validation, accuracy fixtures, storage/cancellation/retry/idempotency contracts, provider access and accepted limitations. Never treat unavailable extraction as a successful manual or guessed takeoff.

Verify actual worker concurrency/lease loss, crash/restart, stale input/source, cancellation/finalization races, bounded retries, permission/scope denial, immutable history, browser/mobile, coherent recovery and preserving-preview/accounting checks. Keep all prior identity/scanner/storage, provider/company/legal, field-validation and complete pilot acceptance gates open.
