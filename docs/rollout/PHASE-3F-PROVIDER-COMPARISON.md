# Phase 3F — provider comparison and provisional decision

Research checked October 18, 2026. User first requested comparison, then delegated a reversible engineering choice. This is a research and qualification-preparation decision, not vendor procurement, provider acceptance, an API connection or an accuracy certification.

## Provisional choices

**Existing-property/address measurements: EagleView Measurement Orders.** Its official documentation describes address/report ordering, status tracking, structured or file results and webhooks. That documented integration lifecycle makes it the first address-measurement qualification candidate for RoofUs. This is an engineering inference about integration fit, not a claim that its measurements beat other providers. [Official Measurement Orders overview](https://developer.eagleview.com/user-guides/developer-guides/measurement-orders-api).

**Uploaded blueprints: HOVER.** Its current developer documentation describes blueprint workflows, and its measurement documentation exposes structured JSON. This is the first blueprint qualification candidate. Confirm actual API entitlements, supported request shape, output geometry and commercial terms before implementation. [Specify Details workflow](https://developers.hover.to/reference/blueprint-upload-specify-details), [JSON measurements](https://developers.hover.to/reference/get-json-measurements).

Neither choice configures the Phase 3E adapter. Both can be revisited without changing reviewed takeoffs, commercial terms or accounting.

## Comparison

| Option | Source/workflow fit | Official evidence found | Qualification conclusion |
| --- | --- | --- | --- |
| EagleView Measurement Orders | Existing property identified by address | Documented measurement-order lifecycle and structured/file retrieval | First address-based candidate; do not treat it as an arbitrary blueprint upload service |
| HOVER | Blueprints and separately supported property photo capture | Current blueprint workflows and measurement JSON documentation | First blueprint candidate; exact endpoint/entitlements and structure selection still need proof |
| GAF Takeoff | Residential construction drawings | Product page lists blueprint inputs and PDF/XML/DXF outputs | Blueprint fallback; supported third-party API and reuse rights remain unestablished |
| GAF QuickMeasure | Existing-property roof report | Official roof/pitch/imagery report offering | Useful address-report comparator; third-party integration contract remains unestablished |
| Roofr | Reports within its own roofing platform | Pricing FAQ explicitly limits embedding its tools into external CRMs | Poor fit as RoofUs's embedded supplier under its current published position; manual report comparison only unless written partner access changes that |

Roofr supports selected business integrations, which is different from offering its tools as an embedded RoofUs measurement provider. Do not infer a standalone ordering API from the existence of Zapier, supplier or accounting integrations. [Roofr pricing/integration FAQ](https://roofr.com/pricing).

GAF Takeoff's current page excludes commercial blueprints and describes the need for a roof diagram plus elevations. This narrows its fallback role; do not promise commercial coverage. GAF QuickMeasure is a separate product and must not be used as evidence of a blueprint API. [GAF Takeoff](https://www.gaf.com/en-us/resources/business-services/takeoff), [GAF QuickMeasure](https://www.gaf.com/en-us/resources/business-services/quickmeasure).

## Access and documentation assessment

EagleView documents backend client-credentials authentication and an ordering-account requirement for Measurement Orders. Its public sandbox descriptions distinguish API products and data environments; Property Data trial access does not prove Measurement Orders production access or report licensing. Confirm the selected product and account explicitly. [Client credentials](https://developer.eagleview.com/documentation/authentication-methods/v1/client-credentials), [official documentation index](https://developer.eagleview.com/llms.txt).

HOVER documents OAuth authorization-code consent and notes that integrations must be enabled for the organization. Blueprint access also has a feature entitlement. A successful general login would not prove blueprint access or billing configuration. [HOVER OAuth guide](https://developers.hover.to/docs/oauth-20-authentication), [blueprint workflow requirements](https://developers.hover.to/reference/blueprint-upload-build-all).

The obsolete HOVER reference URL /reference/blueprintupload returned 404 during this research. Current Specify Details documentation displays a literal '(COPY)' artifact in its endpoint/sample. Treat that as a documentation issue requiring confirmation, not a URL to implement. The correct product behavior and request schema need verification with the provider; no literal sample was copied into a live adapter. [Current Specify Details reference](https://developers.hover.to/reference/blueprint-upload-specify-details).

HOVER's Build All workflow may produce separately billed projects for multiple structures or variations. RoofUs should provisionally prefer explicit structure/deliverable selection, not automatically send a whole development plan for all variations. The current help material describes elevations and floor plans as input requirements. [Build All reference](https://developers.hover.to/reference/blueprint-upload-build-all), [blueprint preparation guide](https://help.hover.to/en/articles/6383819-how-to-upload-a-blueprint).

Public documentation establishes product capabilities, not RoofUs-specific idempotency, definitive-absence, cancellation, privacy or price acceptance. Webhook registration/verification is not by itself proof of authenticated delivery or safe replay. EagleView documents a webhook-security mechanism; it still needs testing with the chosen product/account. HOVER delivery retries similarly require duplicate-safe consumer behavior. [EagleView documentation index, webhook-security entry](https://developer.eagleview.com/llms.txt), [HOVER webhooks](https://developers.hover.to/docs/leveraging-hovers-webhooks).

## Commercial snapshot, not an API quote

Public product pricing is an initial comparison aid. GAF Takeoff lists $49 single-family and $79 multi-family per building; GAF QuickMeasure lists a $20 single-family price for other pros alongside certification-specific pricing. Restrictions apply. These prices do not establish external-API access, bulk terms or RoofUs redistribution rights. [Takeoff pricing](https://www.gaf.com/en-us/resources/business-services/takeoff), [QuickMeasure pricing](https://www.gaf.com/en-us/resources/business-services/quickmeasure).

Roofr's current page lists a $19 Starter report and lower per-report pricing under paid plans; it also shows differing plan/rush combinations. Compare a written quote for the actual volume and workflow rather than assuming the lowest headline price. HOVER's blueprint help page gives an entry per-job price but explains structure-size/variation billing. EagleView Measurement Orders commercial pricing was not established by the developer sources reviewed. [Roofr pricing](https://roofr.com/pricing), [HOVER blueprint pricing/context](https://help.hover.to/en/articles/6383819-how-to-upload-a-blueprint).

Before purchasing, obtain the actual per-order/deliverable rate, subscription minimum, rush/cancellation/rework charges, taxes, failed-order policy, duplicate-order remedies, billing-account authorization and data-use rights. Nothing was purchased or sent to any provider during this work.

## Required architecture before a concrete adapter

The existing Phase 3E seam is an uploaded-file extraction contract. An address-based order is a different request profile: it must pin the canonical property/address revision, selected structures and order type, provider identity and authorized billing account. Its report and licensed imagery need their own retained provenance. An arbitrary PDF must not be relabelled as an address order to fit the existing interface.

Provider geometry may use native 3D or geographic coordinates. It cannot be silently interpreted as the existing calibrated plan-coordinate model. Require documented units, datum/transform, facet IDs, pitch meaning, edge classification and plan-versus-slope semantics. Reject overlapping levels or unsupported topology that cannot be represented safely. A property outline alone does not establish roof facets or roof pitch.

For blueprints, pin every required source/elevation/plan version and the explicitly selected structure. The current single-source, ten-page/5 MiB RoofUs limits are not automatically enlarged to match vendor upload limits. Any multi-file/profile extension needs its own limits, scanner, authorization, cancellation and coherent recovery tests. Never omit required elevations or fabricate pitch to satisfy a provider.

Preserve native report bytes/hash, provider/model version, request identity, canonical normalized candidate, mapping evidence and explicit limitations. Keep unknown fields unknown. Do not infer quantities from a PDF title, provider aggregate, material list or vague precision claim.

## Qualification evidence required before activation

Record actual account entitlements; supported input/output versions; scope/cost authorization; privacy, retention/deletion and licensing acceptance; rate limits; authenticated event verification; and real sandbox/production distinctions. Execute contract tests proving stable duplicate-order identity, in-flight lookup, late responses, definitive absence, best-effort cancellation, uncertain billing, restart/reconciliation and source withdrawal. A timeout is not absence and cannot authorize another order.

Then run a frozen, independently reviewed real-source corpus with the protocol in [PHASE-3F-BENCHMARK-PROTOCOL.md](PHASE-3F-BENCHMARK-PROTOCOL.md). Vendor samples may help map formats; they do not replace independent ground truth or representative Texas cases. Accuracy ranking remains unmeasured. Provider qualification, actual real-source benchmarking and production release remain open.
