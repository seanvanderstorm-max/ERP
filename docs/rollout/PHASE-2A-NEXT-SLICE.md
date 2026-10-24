# Phase 2A — CRM foundation

October 17, 2026. This scoped increment is now implemented and verified in synthetic development; see [delivery](PHASE-2A-IMPLEMENTATION.md). The existing master specification's Phase 2 destination remains lead-to-inspection-to-estimate-to-signed-contract. The remaining paragraphs preserve the accepted scope; the next proposed increment is [inspection foundation](PHASE-2B-NEXT-SLICE.md).

Add scoped lead/opportunity records linked to canonical customers and properties, assigned ownership, source attribution, configurable stages, next action/due date, notes and append-only activity history. Model qualification, loss reasons and duplicate review explicitly. A lead is not an accounting transaction, contract, approved estimate or production job.

Use the protected RoofUs interface and existing session/grant/branch boundaries. Keep stable IDs, revision conflicts, idempotent creation, current authorization before retries and durable audit. Do not create parallel customer/property masters or silently merge records. Any conversion into a canonical job must preserve lead lineage and be separately accepted; existing document ownership must remain explicit during conversion.

Deliver one synthetic vertical slice: capture an inbound lead, link the right customer/property, assign it, record an activity and follow-up, advance or close the opportunity, and retrieve its full history after restart. Demonstrate wrong company/entity/branch denials, revoked permissions, duplicate handling, stale edits, safe retries, search/filtering and audit/recovery consistency. No outbound email/SMS, provider lead imports or external messages are authorized by this planning note.

Inspection capture, measurement ingestion, pricing assemblies, estimate versions, proposal delivery, signatures and frozen commercial terms belong to following scoped increments. Plan their evidence and dependencies without labeling placeholder screens as implemented features.

Before live rollout, retain Phase 1's actual identity/scanner acceptance, retention/storage operations, recovery review, pilot role assignments and business-policy sign-off. QuickBooks/AccuLynx remain the existing systems; accounting authority and Sage-depth requirements remain governed by the master plan.
