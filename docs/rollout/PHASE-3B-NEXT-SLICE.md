# Phase 3B — controlled estimating quantity bindings

Original approved scope after Phase 3A. Delivered October 18, 2026 in synthetic development; not production released. See [implementation](PHASE-3B-IMPLEMENTATION.md) and [verification](phase3b-verification.json). Next proposed slice: [Phase 3C reviewed roof geometry](PHASE-3C-NEXT-SLICE.md).

Bring reviewed takeoff quantities into draft estimating through explicit selection. Pin the exact reviewed takeoff version, quantity key, canonical unit, base/waste choice, source document hash, result hash and review provenance on each bound estimate line. Validate same canonical property/job context against the estimate's inspection/lead lineage; a compatible explicit association may be needed because takeoffs currently belong to canonical jobs and estimates begin from inspections.

Define an explicit safe units mapping, including square/squares/sqft and linear units, using exact arithmetic. Never apply waste twice. Require users to choose whether the takeoff base or waste-inclusive value is the estimating basis. Keep manual/estimated/field-verified provenance distinct; takeoff review alone never establishes field verification.

Existing approved estimates, prepared proposals, executed deliveries, accepted contracts and frozen job budgets must remain unchanged. New source/measurement versions require explicit draft revision/rebase, show differences and invalidate the affected review. Existing unrelated estimate lines and their commercial preparer attribution must remain intact.

Add public API, actual browser/mobile and recovery tests for source freshness, reviewed eligibility, same-property lineage, unit compatibility, double-waste prevention, stale commands, dropped responses, scope isolation and historical reproducibility. Preserve the preview and accounting screens as in earlier slices.

Later increments can add supported polygon/pitch geometry, document extraction workers and provider/AI suggestions, each with evaluated source/scale/accuracy/failure acceptance criteria. No automatic roof reconstruction or live provider import is implied by this next slice. Keep all prior production/company/legal/scanner/pilot gates open.
