# Phase 3C — reviewed roof geometry and slope-aware quantities

October 18, 2026. Implemented and verified in local synthetic development. Not production released. Production identity/scanner/storage, company authority, provider/legal and complete pilot acceptance remain open.

## Delivered workspace

**Takeoffs → New intake / Revise takeoff → Add roof geometry** now supports calibrated coordinate entry, roof-plane vertices, declared rise/run pitch, classified straight edges and a live declared-coordinate sketch. Users enter their own dimensions and calibration; no dimensions or pitch are guessed. Every plane/edge requires a label, confidence and limitations. Existing manual quantity rows can be retained alongside geometry within the combined limit.

The workspace distinguishes horizontal **plan area**, slope-adjusted **surface area**, source waste and classified feature length. Individual results show pitch or directional edge slope, calibration and quantity meaning. Aggregate cards sum individual rounded results; those totals are not additional bindable quantities. Changing geometry shows the previous processed geometry totals while retaining original coordinates and results in history.

The sketch is an aid to reviewing entered coordinates. It does not trace, align, extract or verify the private PDF/image. Its SVG layout uses browser numbers only for display; all authoritative quantities are calculated on the server with decimal strings and BigInt arithmetic. The shared view says **Declared roof geometry**, including before review, and the normal takeoff workflow separately shows intake/review-ready/reviewed state.

## Supported geometry contract

The optional `input.geometry` uses schema `roof-geometry-v1`:

- One shared two-dimensional plan-coordinate level and one drawing/real-distance calibration for the package.
- Real-distance units: feet, inches or meters. Coordinates are arbitrary drawing-grid units interpreted through the explicit calibration.
- Up to 20 convex roof planes, each with 3–12 unique vertices in perimeter order, an explicit uniform rise/run, waste, confidence and limitations.
- Up to 80 straight linear features with explicit classification, endpoints and plan/slope length basis.
- At most 100 output quantities across all legacy rows, planes and features.

Coordinates are signed plain decimals with up to six places and absolute value at most 1,000,000. Calibration distances and pitch run are positive bounded decimals; rise may explicitly be zero. Supported rise/run is 0–4. Waste is 0–100% with up to six decimal places, consistent with the takeoff foundation. No exponent notation, missing pitch, zero scale or implicit unit inference is accepted.

Each plane must be simple, nondegenerate and convex. Repeated closing vertices, repeated corners, collinear redundant corners, self-intersections, concavity and zero-area outlines are rejected. Users can split a supported concave outline into adjacent convex planes. Holes, curves and overlapping multi-level roof footprints remain unsupported in this slice.

Plane interiors must not overlap or duplicate; exact shared boundaries are allowed. Convex separating-axis checks use exact integer coordinates and permit touching intervals without inventing a tolerance. This is a single-plan-level rule: RoofUs does not silently interpret footprint overlap as an upper/lower roof relationship.

Features are independent declared straight segments. Classification supports eave, rake, ridge, hip, valley, wall flashing, step flashing, drip edge and other. Endpoints must differ. Reversed duplicates and partially overlapping collinear segments are rejected even when classifications differ, preventing duplicate length. Shared endpoints and crossing non-collinear segments are allowed. Feature-to-plane adjacency and physical roof topology are not inferred; users must state and review their source limitations. Reuse a reviewed feature quantity on different estimate components rather than duplicating that physical segment.

## Calibration and slope semantics

Calibration records a known **drawing distance**, corresponding **real distance**, the real-distance unit, and evidence/limitations. For example, two drawing units corresponding to one real foot produce a 0.5 ft/grid-unit scale. Area uses that ratio squared. Signed coordinates and either polygon winding are supported.

This calibration belongs to the new roof-coordinate model. The existing takeoff `scale` continues to affect only legacy rectangle/triangle dimension rows. It never multiplies the new calibrated geometry again. Both explanations remain in the retained input; UI copy states their separate scopes.

Plane area uses horizontal shoelace area multiplied by the declared uniform slope factor `sqrt(run² + rise²) / run`. An explicit zero rise is flat. No pitch is inferred from an image, roof material, edge label or other plane.

A feature marked **plan** uses calibrated endpoint distance with no slope adjustment and must not supply rise/run. A feature marked **slope** requires explicit **directional rise/run along that feature**. A plane's pitch alone does not determine hip, valley or rake length. The editor calls this out before accepting directional slope inputs.

## Exact arithmetic and rounding

Decimal coordinates and dimensions become scaled integers. Plan area uses the exact shoelace numerator; ft/in/m conversion uses exact rational factors (including 0.3048 m per international foot). Line distance and slope-adjusted area/length can be irrational.

The implementation rounds `sqrt(N) / D` by taking an integer square root and comparing the exact squared midpoint. It does not approximate a floating-point slope factor and multiply that rounded factor into the quantity. Positive half-up rounding occurs at the final row result to six canonical decimal places.

Base and waste-inclusive quantities are computed independently from the unrounded exact expression. For example:

| Declared input | Independent expected result |
|---|---|
| 40 × 25 ft horizontal plane, pitch 5:12 | 1,000 sqft plan; 1,083.333333 sqft surface |
| Same plane, 10% waste | 1,191.666667 sqft including waste |
| Same plane, pitch 12:12 | 1,414.213562 sqft surface |
| 3.048 × 3.048 m plane, pitch 9:12 | 100 sqft plan; 125 sqft surface |
| 4 × 3 right-triangle plane, zero rise | 6 sqft plan and surface |
| Feature endpoints differing by 30 and 40 ft | 50 ft plan length |
| Same feature, directional rise/run 3:4 | 62.5 ft slope length |

The 5:12 waste result intentionally differs from applying waste to an already rounded base value. Each individual canonical result must round positive and remain at most one billion; plan area/plan length must also remain positive at supported precision. Package totals sum already rounded valid rows and can exceed a single-row limit. The estimating binding seam retains its stricter one-million quantity limit and separate unit rounding.

## Processing, review and estimating

Structural/shape errors are rejected before saving a new intake revision. A valid declared geometry input can still produce an out-of-range quantity: processing then retains a `failed` outcome with `INVALID_ROOF_GEOMETRY` and no quantities. No fallback dimensions or fabricated results are returned.

All existing private-source gates remain: correct canonical job/property, active allowed branch, exact retained/current document version, non-retired supported source, clean scanner verdict, verified private bytes/hash and non-archived job. Geometry cannot bypass quarantine or independently promote a file to trusted status.

Existing bounded synchronous processing, optimistic revisions, advisory/row locks, receipts, three-attempt limit, immutable snapshots and rollback behavior continue to apply. Independent review acknowledges the exact calculated result hash. Changing geometry/calibration/pitch clears current result and review through an explicit takeoff revision. No-op/title-only changes retain actual preparer attribution.

Geometry quantities feed the Phase 3B binding seam as stable per-plane/per-feature keys in canonical square feet or feet. Plane base quantity means **surface area**, with horizontal plan area retained in its geometry evidence. Feature base quantity retains its explicit plan/slope meaning. Each selected result carries original vertices/endpoints, calibration, pitch, classification, confidence and limitations, with `fieldVerified:false`.

Reviewed handoffs and estimate binding assumptions additionally retain the new calibration/unit context. The original selected quantity row contains the complete geometry provenance needed to interpret the value. Base versus waste-inclusive binding remains explicit; waste-inclusive quantity forces zero additional estimating waste.

An approved estimate, prepared proposal, executed artifact, contract or job baseline remains unchanged when geometry changes. Further estimating requires an explicit revised draft and reviewed quantity rebind, followed by fresh commercial approval. Browser checks exercise this full change path and retain the original approved quantity and price history.

## Compatibility and persistence

Geometry is optional in existing JSON input. If it is absent, normalized legacy input and `takeoff-v1` output retain their exact shape and calculations. The optional field is not added as null. Inputs containing geometry produce `takeoff-v2` results with explicit geometry summary and quantity provenance.

Existing tables, grants and command routes are reused; no database migration or runtime permission broadening was required. Readiness still checks 40 forced-RLS tables. Applied migrations were not edited. Old takeoff and estimate snapshots/receipts remain reproducible, and removed/replaced geometry remains retained in historical versions.

## Verification and recovery

Fresh verification passed **77 API/database tests + 28 application/accounting tests = 105**, plus **12 actual Chrome checks**, API/UI builds (1,609 modules) and an independent review. Review found one minor wording issue on unreviewed geometry; it was corrected. No unresolved material findings remain.

Checks cover independent numerical fixtures, calibration and unit conversion, winding/signed coordinates, flat/irrational pitch, directional slope, invalid/overlapping/duplicate shapes, maximum 100-quantity input, above-one-million takeoff output, overflow failure with no quantities, clean-source review gates, stale revisions, actual parallel processing replay, failed-history rollback, frozen approved terms, explicit estimating rebind, mobile sketch/layout, restart/history, cancel, scope changes and accounting availability.

Recovery now includes a reviewed geometry package and its geometry-bound estimate/alternative in the same exported repeatable-read snapshot as all prior manifests and `pg_dump`. Restored source bytes, geometry engine calculations, plan/surface/edge evidence, estimate binding hashes and receipts reproduce. Restored identity sessions and recipient links remain invalidated as before.

The preserving preview was restarted with the existing admin/admin test login, without fixture reset or inserted example business records. Before/after hashes match for every captured canonical, private document/content/audit, CRM, inspection, estimate, proposal, delivery, contract and takeoff record. The public-build scan checked 39 files and denied private paths; credentials, local signing key, fixtures, source maps and rollout documents remain excluded.

Evidence: `phase3c-verification.json`, browser, restore, preview-preservation, preview-login and public-build-scan reports in this directory. The controlled browser runner is `services/roof-api/tests/browser/verify-roof-geometry.mjs` and uses only the isolated marked test database on port 8788.

## Remaining gates and next slice

This is declared/source-referenced geometry, not automatic roof reconstruction, extraction, AI measurement or field verification. Production scanner/storage and validated field measurement acceptance remain required. The local preview still leaves new uploads quarantined because no production scanner is configured.

Full Phase 3 remains in progress. The next proposed slice is durable takeoff processing jobs and recovery; external extraction/provider adapters require a separately accepted accuracy, source, storage and failure contract. No live imports, external provider effects, purchase commitments, job-budget changes or financial postings were created.
