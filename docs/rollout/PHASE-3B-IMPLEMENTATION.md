# Phase 3B — controlled estimating quantity bindings

October 18, 2026. Implemented and verified in local synthetic development. Not production released. Prior identity, scanner/storage, company, provider, legal and pilot acceptance gates remain open.

## Delivered workflow

The **Estimates** detail workspace now has a **Reviewed takeoff quantities** section. An authorized estimator explicitly selects a saved component, a compatible reviewed takeoff, a quantity, target unit, base/waste choice and change reason. It shows saved versus selected quantities before committing. The command uses saved component prices and tax decisions; users are told to save commercial edits first.

Binding changes only the selected component's quantity, unit, waste, quantity basis and quantity source note. Cost category, unit cost, price provenance, selling policy, tax class, label and notes remain intact. Other component lines, discount and tax policy remain intact. The selected component becomes `takeoff_reviewed`, separate from `inspection_verified` and manual estimating assumptions. Field verification remains false.

Bound quantity, unit, waste and basis fields are protected in the editor. Removing a bound component or assembly requires explicitly detaching first. Ordinary API updates, previews, inspection rebase and create cannot inject, replace or remove bindings. Price/note/category edits remain available. A title-only/no-op save preserves the actual commercial preparer; a real commercial/binding change updates attribution and clears approval/review data.

Detaching is also an explicit versioned command. It retains the current quantity, unit, waste and prices as an `estimated` assumption with the reason; it does not erase historical provenance. New binding selection is unavailable without all takeoff read dependencies. Existing authorized estimate records remain usable; the UI does not call a denied source endpoint merely because the estimating page is open.

## Canonical association and source eligibility

Takeoffs belong to jobs, while estimates originate from inspections/leads. This slice records an explicit association within each binding: selected canonical job ID and reviewed job revision plus the estimate's lead, inspection, customer, property and branch. It does not infer a job from a similar address or customer name.

The selected takeoff must exactly match the estimate's canonical customer/property/branch and current allowed branch scope. The estimator selects the takeoff job ID/revision explicitly; a changed job revision conflicts before binding. All bound lines in one estimate must use the same job. If the job was converted from a contract, its contract lead must match the estimate lead. An unconverted job can be explicitly associated at this matching canonical scope; the association is retained as evidence. This command does not convert a job or change a contract.

Only an independently reviewed current takeoff is eligible. The shared transactional boundary locks the takeoff, checks its exact revision and retained version/hash, locks and refreshes the job, requires a current non-retired document version and clean scanner verdict, verifies private bytes/hash and reproduces quantity calculations. Archived jobs, unreviewed/failed packages, quarantined sources, incompatible jobs, stale source/document versions and mismatched hashes fail closed.

Compatible source listing is paginated and filtered by estimate scope, reviewed state, current source metadata, non-archived job and converted-lead compatibility. Binding repeats authoritative checks under locks; a candidate displayed earlier is never sufficient proof at commit time.

## Exact unit and waste rules

| Takeoff canonical unit | Estimate target units | Rule |
|---|---|---|
| `sqft` | `sq_ft` / `sqft` | Same square-foot quantity; persist `sq_ft` |
| `sqft` | `squares` / `square` | Divide by 100; persist `squares` |
| `ft` | `ft`, `in` | Same feet or multiply by 12 |
| `count` | `count`, `each` | Same quantity; whole numbers required |

No area-to-linear, area-to-count, ambiguous lot/hour or unsupported unit mapping is inferred. Phase 3A already converts declared meter/inch inputs to canonical feet/square feet; Phase 3B maps those canonical outputs to supported estimating units.

Conversions use exact BigInt rational arithmetic with positive half-up rounding to six decimal places. Reject zero-rounded results, quantities above the estimate limit of one million and fractional count/each. Preserve the rounded takeoff canonical values and exact selected unit/value. Phase 3A source rounding, Phase 3B unit rounding and normal estimate extension-to-cents rounding remain distinct, explicit boundaries.

**Base selection** imports the source base quantity and requires an explicit estimating waste percentage (0–100%, up to two decimal places). **Waste-inclusive selection** imports the takeoff's already extended quantity and requires estimating waste exactly zero. Both modes retain source base/waste-inclusive values, source waste percentage and the estimator's chosen policy. No second waste extension is allowed on waste-inclusive imports.

For the independent test fixture, 1,000 sqft base with 10% estimating waste maps to 10 squares plus 10%. Its 1,100 sqft waste-inclusive alternative maps to 11 squares plus zero. Both produce the same fixture cost. Fractional quantities can cross different documented rounding boundaries; the implementation does not promise universal equivalence between these two policies.

## Retained evidence and historical behavior

Each selected line retains an optional `takeoffBinding` inside its commercial snapshot. It pins schema, takeoff ID/revision, retained takeoff-version ID/hash, result hash, source document/version/hash and scanner metadata, stable quantity key and original calculation row, base/waste choice, target unit, estimating waste, declared source locator/scale/limitations, review/preparer evidence and canonical association. The full takeoff snapshot remains in immutable takeoff history; it is not duplicated in every bound line.

Old unbound commercial JSON is unchanged: the optional field is absent, not added as null. Earlier snapshots and receipts remain reproducible. Migration `012_estimate_quantity_bindings.sql` extends only the estimate-version action check for binding/detachment. No applied migration checksum was edited, no new current-record columns were added and no table permissions were broadened. Readiness continues checking 40 forced-RLS tables.

Submit and approve check both the pinned inspection and every current takeoff source, and verify binding evidence against retained reviewed versions. A source change blocks further review and is shown in estimate detail. It does not mutate existing quantities/totals or silently reprice anything.

An approved estimate remains frozen. To use changed quantities, explicitly create a revised draft, review the changed source and rebind/detach the affected components, then obtain fresh independent commercial approval. Old estimate versions, prepared proposals, delivery artifacts, contracts and job baselines retain their original snapshots. Internal alternatives retain pinned binding evidence and undergo the same current-source checks before submission.

## API, permissions and concurrency

- `GET /v1/estimates/:id/takeoff-sources?limit=100&afterId=...`
- `POST /v1/estimates/:id/bind-takeoff`
- `POST /v1/estimates/:id/unbind-takeoff`

Binding payload: `lineKey`, `takeoffId`, `takeoffRevision`, `jobId`, `jobRevision`, `quantityKey`, `selection` (`base` or `with_waste`), `targetUnit`, `wastePercent`, `reason`. Detachment payload: `lineKey`, `reason`. Both commands require a stable `Idempotency-Key` and the exact current estimate `If-Match` revision.

Both commands require existing estimate/inspection read rights, `estimates:update` and `estimates:bind-takeoff`. Source listing and binding additionally require `takeoffs:read`, `jobs:read`, `documents:read` and `properties:read`. Current branch and action authority apply on replay. Detachment can resolve a retained source association without requesting newly denied takeoff data. Submit/approve of bound estimates require source read dependencies to verify current evidence.

One transaction locks estimate/source/job, validates current state, calculates resulting commercials and appends the estimate version and receipt. Failed history writes roll back the entire change. Advisory command locks and bounded deadlock/serialization retries retain existing behavior. Concurrent independent connections cannot both change the same revision. Same-key retries return the exact retained response; different input with the same key conflicts.

The browser holds pending command payload/key in memory only. Uncertain responses lock input and allow only the matching command and component to retry. Authentication/scope changes clear private state. No browser storage or external provider call is used.

## Verification and recovery

Fresh evidence: **70 API/database tests + 28 application/accounting tests = 98 passed**, **12 actual Chrome checks**, successful API/UI builds (1,608 modules; lazy quantity-binding workspace), independent read-only review with no additional material findings.

Coverage includes exact conversion/rounding/waste, forged generic edits, wrong property, converted job's wrong lead at the same property, stale job/source/document revisions, quarantined/unreviewed packages, independent approval, source change after approval, stale source after submission, real parallel connections, failed history rollback, revoked read rights on replay, retained evidence corruption, lost browser binding/detachment responses, mobile, restart/history, partial permissions, branch reassignment and accounting availability.

The estimate recovery manifest now validates each bound line against its retained reviewed takeoff version and reproduces conversion/provenance. The coherent dump/restore fixture includes two bound lines (approved base estimate and internal alternative), takeoff/source bytes, downstream proposal/delivery/contract evidence, and binding receipt replay. Existing restored authentication/link invalidation remains in force.

The preserving preview was migrated additively and restarted with the existing admin/admin test login. Before/after digests cover all existing business records, including takeoff tables. They match. No example business records were inserted in the preview. The build scan checked 39 public files and denied private paths; credentials, local adapter key, private fixtures, source maps and rollout documents are excluded.

See `phase3b-verification.json`, `phase3b-browser-verification.json`, `phase3b-restore-verification.json`, `phase3b-preview-preservation.json`, `phase3b-preview-login.json` and `phase3b-public-build-scan.json`.

## Remaining gates

The local preview still has no production scanner: new uploads remain quarantined until an accepted scanner is configured. Clean-source demonstrations use isolated controlled synthetic fixtures. This phase adds no automatic roof reconstruction, geometry extraction, live import, legal acceptance, purchase commitment, job-budget change or accounting posting. Production deployment, company review authority, validated field measurements and complete pilot acceptance remain open.
