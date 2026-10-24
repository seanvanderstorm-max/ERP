# Phase 3C — reviewed roof geometry and slope-aware quantities

Original approved scope after Phase 3A and Phase 3B. Delivered October 18, 2026 in synthetic development; not production released. See [implementation](PHASE-3C-IMPLEMENTATION.md) and [verification](phase3c-verification.json). Next proposed increment: [Phase 3D durable takeoff processing](PHASE-3D-NEXT-SLICE.md).

Extend takeoff packages with explicitly entered, source-referenced roof planes and linear features. Support a bounded, validated geometry model with clear coordinate units and scale calibration, manual planar polygons or supported simpler shapes, explicit slope/pitch assumptions and roof-edge classifications. Retain all input geometry, calculation engine/version, assumptions, confidence and limitations. Never call declared geometry extracted or field-verified.

Define independent numeric fixtures for polygon areas, pitch/surface-area conversion and linear roof features, including unit/rounding policy and unsupported geometry rejection. Distinguish plan area from surface area. Check degenerate/self-intersecting shapes, duplicate geometry and overlapping/double-counted planes, bounded dimensions/coordinates, invalid scale, excessive complexity and quantity limits. Do not infer missing pitch or dimensions.

Geometry revisions follow existing intake/process/review history and independent review. Source freshness and private clean-file gates remain required. Reviewed geometry quantities feed the Phase 3B binding seam through stable quantity keys and exact canonical units, with explicit base/waste selection and estimating rebind. Old approved estimates, downstream terms and job budgets remain frozen.

Provide useful protected editing/review UI, source/geometry provenance and before/after quantities, with browser/mobile, API, numerical, concurrency, recovery and preview/accounting preservation evidence. Keep processing bounded and failure results explicit. Add asynchronous extraction/provider workers only in a separately specified slice after source handling, accuracy metrics, cancellation/retry/storage contracts and accepted provider access are available.

Keep all production scanner/storage, identity, provider/company/legal and pilot acceptance gates open. No automatic roof reconstruction, AI-generated measurements or live imports are authorized by this proposed geometry scope.
