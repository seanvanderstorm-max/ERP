# Phase 3F — local benchmark protocol and implementation

Implemented locally October 18, 2026. Comparison and method/tooling can be development-verified; provider qualification and actual real-source benchmarking are not complete. The evaluator makes no network/provider call and cannot enable an adapter.

## Delivered workflow

Takeoffs → Provider qualification & real-source benchmarks shows a protected, read-only comparison with reversible provisional choices, official source links, workflow filters and open gates. EagleView is the address-measurement priority; HOVER is the blueprint priority. Existing extraction availability remains false without an explicitly configured adapter. No schema migration, vendor account, company record, order or financial effect is created by this view.

The local CLI evaluates evidence already obtained under an authorized process. It checks evidence-file bindings, frozen expectations and normalized per-feature observations. This is separate from executing a live benchmark: raw-to-normalized mapping, field authenticity, provider access and company approval still require independent review. Its output always says providerQualified=false, activationEnabled=false and realBenchmarkExecuted=false, even when numerical thresholds are met.

## Prepare a frozen corpus

Use pseudonymous case IDs; keep addresses, source files, report bytes and field notes in the private benchmark folder. Do not put real cases in public/, dist/, committed source fixtures or the synthetic preserving preview. Source rights and data-sharing terms must be accepted before sending any real files externally. No real corpus was supplied or transmitted in this phase.

Separate address-measurement and blueprint-extraction datasets. For existing structures, ground truth should be independently measured/surveyed as-built evidence. For unbuilt projects, use an independent annotated plan takeoff and explicitly label its basis independent_plan_takeoff; do not claim field verification of an unbuilt roof. Preserve source dates, units, measurement uncertainty, method and independent reviewer evidence outside the normalized summary.

The first real benchmark has a tooling floor of 30 positive and 10 negative distinct cases, not a statistical certification. Select representative simple/complex, low/high-pitch, mixed-feature and difficult/unsupported cases. Cover planes, eaves, rakes, ridges, hips and valleys. Repeated source bytes and repeated provider-order identities cannot inflate sample counts. Property/structure independence still requires human review: different images or order IDs alone do not prove independent roofs.

Freeze the ground-truth dataset and an independently approved policy before provider observations begin. Dataset preparedBy and reviewedBy must differ. Policy preparedBy and approvedBy must differ. Every truth case and normalized provider mapping also require distinct preparer/reviewer identities. Use canonical stable company actor IDs, not ambiguous display-name variants; whitespace padding is rejected. These declarations are retained evidence, not identity-provider authentication or proof of reviewer honesty.

The blank templates deliberately contain null approvals/references and no cases. They fail validation until populated. Suggested numeric values are proposals only. Company acceptance must consider uncertainty in the measurement method and actual business risk; the synthetic Phase 3E tolerances are not automatically approved for real sources.

## Evidence files

For each manifest case retain four files relative to the manifest directory:

1. sourceFile — the exact authorized source used for this case.
2. truthFile — roof-ground-truth-v1, pinned to the source SHA-256, with frozen timestamp, measurement basis, independent measurer/reviewer and expected features.
3. providerArtifactFile — the original provider result/report as received.
4. observationFile — roof-provider-observation-v1, pinned to source and provider-artifact hashes, provider/version/synthetic flag, stable order identity, mapping/review identities, timestamps, status and normalized features.

Canonical feature fields are key, kind, unit, basis, quantity and pitchRatio. Keys identify an independently reviewed correspondence, not a provider-label guess. Plane quantities are sqft with surface basis; classified edges are ft with plan or slope basis. Plan edges have null pitchRatio. Planes and slope-direction edges require explicit pitch ratios from 0 to 4. Quantities are positive decimal strings to six places, bounded to one billion. These summaries do not validate facet positions, topology, source-page alignment or true field accuracy; those remain separate qualification evidence.

Expected outcomes are candidate or rejected. Candidate observations must match every expected feature exactly in key/classification/unit/basis. Missing/extra features, wrong semantics or out-of-tolerance area/length/pitch fail the case. Negative cases need a completed rejection; an unsafe candidate is always a failure. Pending, timeout, unavailable and failed results stay in the denominator and fail acceptance. No hard case is silently dropped because the provider could not process it.

## Scoring

Area and length use per-feature relative error; pitch uses absolute rise/run ratio error. Tolerance comparisons use exact six-place scaled BigInt arithmetic and cross multiplication, so exact boundary values pass without binary-float artifacts. Displayed error metrics can use floating point; they do not determine pass/fail.

A real dataset must meet the case-count floors and required feature coverage, with every case meeting the policy. Unsafe negative acceptances have zero tolerance. Numerical acceptance never qualifies or activates a provider. Report failures per case, signed quantity bias, error magnitudes, missing feature kinds, unresolved outcomes, case counts and all evidence hashes. No aggregate average can erase a failed feature.

Latency is imported from the recorded observation start/completion timestamps, not measured by the evaluator. It reports nearest-rank p50/p95/max over completed cases, with completed/total denominators. Unfinished cases remain visible failures. Audit the original provider timestamps and event history; manually editing a normalized timestamp is not a measurement. Public vendor turnaround statements are not RoofUs SLAs.

## Run locally

After preparing real evidence under accepted access/terms:

    cd services/roof-api
    npm run benchmark:provider -- path/to/private/manifest.json path/to/new/private/report.json

The evaluator reads only local files. Evidence paths must resolve within the manifest folder, including symlink resolution. It rejects absolute/escaping paths, missing/empty/oversized files, invalid JSON, duplicate case/source/order identities, source/provider/version/hash mismatches, reused provider output as ground truth, missing independent review and after-the-fact policies. Manifest limit: 2 MiB; truth/observation JSON: 256 KiB each; source/native provider artifact: 20 MiB each. Up to 200 cases and 200 features per case.

Output is created exclusively and will not overwrite an existing file. Exit codes: 0 means the supplied numerical policy and corpus checks pass; 2 means a valid evaluation has failed acceptance checks; 1 means invalid input/evidence/path or output failure. None of those codes means provider-qualified or production-ready.

Templates: [manifest](templates/provider-benchmark-manifest.json), [truth](templates/provider-ground-truth.json), [observation](templates/provider-observation.json). Add cases with explicit relative paths; fill actual hashes from retained files. Never paste API secrets into these files or this chat.

## Current evidence and remaining work

The synthetic method self-test uses independent 200 sqft/50 ft expectations, a known 1% perturbation, deliberate failures, exact threshold boundaries and rejected unsafe/unfinished outcomes. It validates the method implementation only. No real provider report, API access or field corpus has been evaluated. The original Phase 3E synthetic replay report remains labelled synthetic.

Current implementation surfaces: extraction/qualification.ts and protected GET /v1/extraction/qualification; ProviderQualification.jsx; extraction/benchmark.ts; scripts/benchmark-provider.ts; provider benchmark/qualification tests. All previous takeoff review/adoption, ledger recovery, source scanning, identity, company/legal and accounting gates remain intact. No additional database tables or permissions are introduced.

Phase 3F remains open for provider account/terms qualification and authorized real-source evaluation. The next external step is to obtain the chosen product/account entitlements and independently reviewed corpus under the established gates. The provisional choices can be changed without altering historical quantities or approved commercial terms.
