# Phase 3E — extraction adapter contracts and accuracy fixtures

October 18, 2026. Implemented and verified in local synthetic development. No real extraction provider is selected, connected, accepted or activated. No real roof extraction accuracy, field verification, production or pilot release is claimed.

## Workspace behavior

Takeoffs now exposes extraction availability. With no configured adapter it clearly says so, retains manual/declared-geometry workflows and offers no extraction request action. This is the state of the preserving local admin/admin preview and production startup. A missing provider cannot return guessed geometry or quietly use a manual fallback.

When an adapter is explicitly injected, the protected Extraction candidates panel supports a pinned request, status/events, cancellation and explicit recovery. Synthetic adapters require a separate acknowledgement and carry a prominent offline-replay label. Candidates remain distinct from saved takeoff inputs and calculated quantities. They show original source filename/hash, adapter ID/version, calibration, plane vertices and pitch, confidence, waste, feature endpoints and directional slope assumptions, normalized source-page evidence regions and limitations.

Adoption requires permission, a source-comparison note, an acknowledgement bound to the exact task ID/output hash and confirmation of that output hash. It creates one new intake revision atomically with provenance, clears current results/review and fences pending calculation work. It never approves quantities. Users must process the new input and a different permitted reviewer must independently review the exact result before estimating handoff. Approved estimates and their earlier bindings remain frozen until explicit commercial revision and reviewed rebind.

Uncertain enqueue/retry/cancel/adopt commands retain their original key, payload and revision in memory. Confirm pending remains available even when polling sees a changed state and removes the original action button. Conflict refresh retrieves current evidence before unlocking. Candidate/history responses are guarded against stale component/selection responses. No private candidate/session material is stored in browser localStorage/sessionStorage.

## Versioned provider-neutral contract

Implementation: services/roof-api/src/extraction/contract.ts. Schema roof-extraction-v1 requires stable provider identity, source hash, input hash, provider ID/version, a truthful synthetic flag, supported status and explicit reason. Output is at most 192 KiB. Exact-field validation rejects arbitrary results, unsupported fields and binding mismatches.

The adapter descriptor fixes its ID, version, synthetic mode and supported formats. The descriptor hash is pinned to the durable request; another provider/version cannot resume an old request. Contract formats are PDF, PNG and JPEG, with a 5 MiB byte ceiling. An actual configured adapter must explicitly declare which of them it supports. The offline collaborator supports only its exact labelled PNG fixture bytes.

Before submission, read-only adapter inspection must supply exact source hash, nonencrypted status and known pages. Unknown/encrypted documents are rejected. Limits are ten pages, 12000 pixels per side, 20 million pixels per page and 40 million aggregate pixels. Each page declares its coordinate width/height/unit and bounded render dimensions. Image sources have exactly one page. Host-side PNG IHDR/JPEG frame checks enforce raster budgets before adapter inspection and require inspection dimensions to match the source header. Inspection itself must be resource bounded and must not submit, bill or create an extraction effect. Real PDF decoding/inspection acceptance belongs to the future provider qualification; this phase does not implement a PDF decoder or certify an inspector.

A candidate must contain supported calibrated roof geometry with no manual quantity fallback. Existing exact geometry validation rejects missing pitch, unknown/zero calibration, unsupported units, overlap/concavity/degeneracy, invalid features and excessive complexity. Every plane/feature needs exactly one evidence record with supported page, an in-page normalized top-left region, explicit pitch and scale basis, and notes. Candidate geometry uses declared plan coordinates; the evidence region is a source locator, not an automatic page-to-roof registration. All confidence, waste and limitations remain explicit. No roof topology or physical accuracy is inferred.

Adapter operations:

- inspect(source, signal): read-only bounded source inspection.
- submit(identity, hashes, source, inspection, signal): idempotent submission for that exact identity and hashes.
- lookup(identity, hashes, signal): authoritative lookup that never submits. A pending or unknown outcome is not absence. An absent outcome must be definitive for that identity, including still-running submissions; elapsed timeout alone is insufficient.
- cancel(identity, hashes, signal): best-effort idempotent cancellation. A subsequent authoritative lookup establishes outcome; cancellation is not treated as proof that an effect never occurred.

Submit returns candidate, rejected or pending. Only lookup may return absent. An authoritative absent lookup closes this request with PROVIDER_EFFECT_ABSENT; it does not trigger another submission. Real provider acceptance must prove identity/idempotency, in-flight lookup, definitive absence, cancellation, authentication and private-data handling, not merely implement matching method names.

## Durable extraction ledger and worker

Migration 015 adds extraction_task, immutable extraction_event, extraction_receipt and immutable synthetic_extraction_effect under tenant/entity forced RLS. Readiness now checks 47 forced-RLS tables and immutable-ledger privileges. Existing operating membership grants gain takeoffs:extract, while takeoffs:extract-work is a separately provisioned worker grant and is excluded from operatingGrants. Cancellation uses takeoffs:cancel-processing. Adoption also needs takeoffs:update. All paths retain takeoff/job/property/document read dependencies and canonical branch access.

Each request pins the entire takeoff input snapshot/version/revision/hash, exact private source hash and immutable adapter descriptor/hash. There is one extraction identity per input generation. States are queued, processing, uncertain, candidate, rejected, failed, cancelled and adopted. No result changes the parent until explicit adoption. Three bounded worker claims are allowed. Defaults are a 30-second lease and a 10-second boundary timeout; trusted settings are bounded to 1–300 seconds for leases and 1–30000 milliseconds for each external call. Timings are observations, not a turnaround guarantee.

Actual adapter work runs outside database transactions. A source inspection precedes durable dispatch recording. The durable dispatched flag and stable provider identity are committed before submit. Any uncertainty after that point recovers through lookup, never another submission. A duplicate submit execution is fenced by the dispatched guard; initial execution also consults the immutable claim snapshot so a duplicate of the same submit lease cannot switch to lookup while its original submit is still starting. A fresh recovery lease can perform lookup.

Lease tokens fence late workers. Worker and original requestor membership rows remain share-locked through checked effects using the scoped helper introduced in Phase 3D. Current generation, source version/hash, scanner approval, job state, branch and current authority are rechecked before dispatch, outcome publication and adoption. Lease time is checked again after potentially blocking preflight. Source replacement, explicit takeoff revision, cancellation or changed authority prevents candidate adoption. Closed submitted work may only reconcile retained evidence under the original identity; it cannot submit again or change the takeoff.

Cancellation clears the active lease and retains submitted uncertainty. The worker may lookup and request best-effort cancellation of still-pending closed work. Unresolved outcomes after three attempts remain visibly unresolved; no absence or successful quantity is invented. A transient failure before submission can be explicitly retried if attempts remain. Invalid inputs, rejected candidates, confirmed absence and exhausted work require a new explicit takeoff generation.

The startExtractionWorker SDK requires an explicit adapter and explicitly provisioned member ID. It refreshes current authority on every poll. It pulls queued/expired work and performs lookup-only cleanup for cancelled submitted work. Open uncertain outcomes require explicit user recovery. Production startup and the preserving preview do not construct this worker or inject an extraction adapter. There is no configured provider module, provider credential or external extraction call in this phase.

## Routes and public data

- GET /v1/extraction/contract: protected availability and bounded contract.
- GET /v1/takeoffs/:id/extractions: paginated scoped requests/candidates.
- GET /v1/extractions/:id/events: paginated scoped immutable evidence.
- POST /v1/takeoffs/:id/extractions: enqueue, with current takeoff If-Match, reason and synthetic acknowledgement matching the adapter.
- POST /v1/extractions/:id/retry, /cancel or /adopt: idempotent command with task If-Match; adoption additionally requires exact output hash and source-comparison acknowledgement.
- POST /v1/extractions/:id/run: separately authorized worker, empty body only. No user-supplied output, source bytes, provider module or lease token is accepted.

Protected public responses omit pinned raw takeoff snapshots, raw adapter output and lease tokens. They expose source metadata and the validated candidate/evidence needed for comparison. Raw immutable evidence stays in the scoped database/backup. Public web assets exclude internal rollout documents, fixture observations, environment values and private signing material.

## Accuracy corpus and interpretation

The independent oracle file is tests/fixtures/extraction/corpus.json. Controlled observations are separately specified in observations.json. Real bounded PNG fixture files carry a synthetic label; the offline collaborator replays observations by exact byte hash. It is not an OCR or vision implementation, and its replay success is not a measurement of roof extraction accuracy. Its synthetic guard rejects the preserving preview and production, accepting only the isolated marked test/restore databases.

Five positive scoring cases independently specify expected quantities and footprint/pitch/calibration truth:

| Case | Independent expected base quantities |
| --- | --- |
| Flat 20 × 10 ft | 200 sqft plane, 30 ft feature |
| 40 × 25 ft at 5:12 | 1083.333333 sqft surface, 50 ft feature |
| Flat 10 × 10 m | 1076.391042 sqft plane, 32.808399 ft feature |
| 80 × 50 drawing units at 0.5 ft/unit, 5:12 | 1083.333333 sqft surface, 50 ft feature |
| Flat 120 × 120 in | 100 sqft plane, 10 ft feature |

The scorer requires an exact quantity-key set and explicit units, at most 0.5% quantity relative error, 0.01 absolute pitch-ratio error, 0.1% calibration relative error and 0.1 ft maximum footprint-vertex distance after cyclic/winding alignment. Extra/missing quantities and unsafe negative acceptances have zero tolerance. Floating point is used only for accuracy comparisons; authoritative quantities remain existing decimal/BigInt arithmetic.

Six negative fixtures cover ambiguous pitch, unknown scale, unsupported topology, encrypted/unknown inspection, page limits and pixel limits. Adversarial inspection cases test contract rejection; they do not demonstrate actual encrypted-PDF decoding. Deliberate 10% scale error, translated footprint and wrong pitch must fail even when another metric remains similar. Recorded latency measures local contract/scoring replay only, with no production SLA. These provisional thresholds validate the scoring harness; company/field and real-provider thresholds still need acceptance before pilot use.

## Recovery and verification

The coherent extraction manifest checks pinned input/source/adapter hashes, bounded inspection, validated output hash, contiguous/latest history, command receipt hashes and actor/event linkage, adopted intake version/receipt linkage, and scoped synthetic effect identities. It joins all prior manifests and pg_dump under one exported snapshot. Restore compares exact evidence first, then fences every restored extraction lease—including scopes outside the exporting operator's branch list—and records recover events. Submitted work remains lookup-only. Old leases cannot regain authority. Sessions/recipient links and prior processing recovery behave as before.

The restore fixture retains three extraction requests, fourteen extraction events and three committed synthetic effects, including an explicitly adopted intake revision alongside prior domains. It fences an unexpired extraction lease, rejects that old lease and confirms the committed outcome through a fresh lookup without a second submit. Candidate/adoption history, old reviewed takeoffs and estimating evidence remain independently reproducible.

Fresh evidence: phase3e-verification.json, phase3e-accuracy-fixtures.json, phase3e-browser-verification.json, phase3e-restore-verification.json, phase3e-preview-preservation.json, phase3e-preview-login.json and phase3e-public-build-scan.json. Actual Chrome uses isolated port 8788 via tests/browser/verify-extraction.mjs with ROOF_BROWSER_SYNTHETIC=roof_phase3e_synthetic and .local/test.env after builds. Never reset the preserving preview on 8787; its fixture helper rejects that database.

All earlier provider-neutral identity, production scanner/storage, authority/legal, field verification and complete pilot acceptance gates remain open. Existing accounting remains available at /demo; no financial or external provider effects are introduced. Next proposed slice: Phase 3F — provider qualification and real-source accuracy benchmarking, requiring an explicitly selected provider, approved private-data terms and authorized ground truth before live execution.
