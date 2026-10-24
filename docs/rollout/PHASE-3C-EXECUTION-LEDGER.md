# Phase 3C execution contract

October 18, 2026. User authorized reviewed roof geometry and slope-aware quantities.

Extend private takeoff input with optional roof-geometry-v1: a single common plan-coordinate level, explicit drawing/real-distance calibration, ft/in/m real units, convex 3–12 vertex roof planes and explicit uniform rise/run pitch. Up to 20 planes and 80 classified straight features, with at most 100 resulting quantities including legacy rows. Features declare plan length or slope length with directional rise/run along that feature; roof pitch is never blindly applied to a hip/valley/rake.

Exact decimal/BigInt geometry validates signed bounded coordinates, nondegenerate convex simple polygons, shared-boundary-compatible but non-overlapping plane interiors, and non-overlapping collinear feature segments. Unsupported concavity, holes, multi-level footprint overlap and automatic geometry extraction remain unavailable. Area is shoelace plan area; surface area uses declared slope factor. Exact rational/integer-square-root rounding avoids floating-point measurement math; retain inputs, plan/surface distinction, calibration, pitch, confidence and limitations.

Preserve absent optional geometry and legacy takeoff-v1 output exactly. New geometry uses versioned takeoff-v2 results, existing clean-source processing, independent review, immutable history/receipt and explicit estimating binding/rebind. No old approved terms, contracts, job baselines or accounting changes. UI supports vertex/feature editing and a declared geometry sketch, before/after results and retained evidence; visual floating-point layout is never authoritative arithmetic.

Verify numerical fixtures, invalid geometry/units/pitch/scale/limits, private source and review gates, stale/racing commands, rollback/history, estimating binding and original version preservation, actual Chrome/mobile, coherent restore and preserving-preview hashes. Independent review required. No production release or live data/provider activity.
