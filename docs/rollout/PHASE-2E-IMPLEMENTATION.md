# Phase 2E — controlled delivery and signature foundation

Delivered October 17, 2026 in synthetic development. This implements the approved provider-neutral foundation using an explicitly configured local test adapter. No external email/signing provider was contacted, and no legally executed agreement or real customer acceptance is claimed. Full Phase 2 and production acceptance remain open.

## Delivered workflow

Open `/workspace` → Deliveries. Create a plan from a currently prepared proposal revision, with explicit sender/recipient names, `.invalid` test email addresses, a UTC access expiry and reason. Expiry must be future, at most 30 days away and no later than the proposal validity end interpreted as 23:59:59.999 UTC. This is a synthetic control convention, not an accepted contract expiry policy.

The plan pins the proposal version ID, number and SHA-256 plus its customer-only presentation. It generates and stores exact UTF-8 HTML bytes with SHA-256 under renderer delivery-html-v1. The renderer escapes text, uses inline styles, contains no scripts or external resources and visibly marks the artifact synthetic. It does not generate a PDF or alter the original artifact to add a signature. The frozen artifact is sandboxed in the preview; an authenticated attachment endpoint returns its exact bytes. Internal cost, markup, margin, supplier provenance, inspection findings and internal source objects are excluded.

A different permitted user authorizes the exact artifact after explicitly verifying the intended test recipient and acknowledging synthetic mode. Authorization atomically creates a stable outbox effect. Plans have prepared, authorized, sent, viewed, declined, expired, executed or withdrawn state; all executions in this increment are synthetic. Changing recipients or terms requires a new plan. A changed prepared proposal invalidates further dispatch/recipient actions on an older plan. Revocation closes access without erasing a retained synthetic execution.

## Outbox and provider boundary

Production startup constructs no adapter. A future live adapter needs its own accepted provider configuration, recipient/sender authority, company-approved agreement terms and verified callbacks before use. Current adapter types and database mode are deliberately synthetic only.

Dispatch claims a 30-second lease in PostgreSQL, performs provider lookup/send outside the transaction, verifies the receipt and finalizes one immutable delivery revision. Effect identity includes delivery/source/artifact/recipient/sender/expiry. Retries use the same effect key. Concurrent leases cannot process the same pending effect simultaneously. Worker attempt counts/leases are operational state, distinct from immutable business versions.

The local adapter records effects in a forced-RLS immutable synthetic provider journal, rather than relying on memory. Provider references derive from stable effect keys. Preview signing keys persist privately in ignored `.local/delivery-adapter-key.json`; they are not bundled, printed or exported publicly. The browser verification restarts both application and adapter after losing a provider response and proves lookup avoids a second send.

If the provider effect committed but business finalization failed, retries reconcile retained provider evidence even after withdrawal, expiry or proposal supersession. They preserve the closed state. A closed/superseded delivery with no prior provider effect is never newly sent during reconciliation. The protected UI exposes reconciliation for an attempted uncertain effect. Failed finalization releases its lease back to pending without changing the stable effect identity.

## Recipient access and synthetic consent

After a simulated send, an authorized operator generates a random 256-bit capability in the browser. Only its SHA-256 reaches link issuance/storage; the raw token stays in memory and a URL fragment. Opening `/sign#…` immediately clears the fragment from the current history entry. No token or private draft enters browser storage, query strings, HTTP paths or third-party requests. Generating a replacement link revokes the previous one.

The server performs a SELECT-only exact-hash capability lookup under forced RLS, then establishes the matching business scope. Every recipient request locks and rechecks current delivery/link state, branch availability, expiry, revocation and prepared proposal identity. Expired, withdrawn, revoked and superseded access is denied even when a form was already open. Portal polling refreshes availability; mutation checks remain authoritative. Restoring a backup invalidates all recipient capabilities.

The portal exposes only the customer presentation, exact frozen artifact/hash, intended recipient name, expiry, state and synthetic-mode declaration. It does not expose internal record IDs, cost/source snapshots or provider/internal signature evidence. The recipient can acknowledge viewing, decline, or type the intended name and test email with affirmative synthetic consent. A signature records exact artifact/source identity, recipient identity, server time, provider reference, authenticated test event and `legalExecution:false`. Knowing the capability and typing matching values is not claimed to verify a real person's identity.

Lost responses retry the original action/body/key. A retained decline confirms on retry without reopening signing. Uncertain consent locks other actions. Revocation/expiry still prevent replay from reopening access. A recorded signature is retained internally after link revocation; it creates no job, invoice, revenue, receivable or payment.

## Callback and API contract

Authenticated provider events bind tenant/entity/branch, envelope ID, provider reference, artifact hash, intended recipient, event ID, kind and occurrence time. HMAC verification occurs before application. New events must fall within five minutes of the server clock; already accepted authenticated duplicates replay their receipt after that window. Reusing an event ID with altered data conflicts. Invalid signatures, mismatched artifacts/recipients and unseen late/terminal events are rejected. Callbacks cannot resurrect withdrawn/expired/executed deliveries. The portal's local event attestation remains explicitly a simulation.

Internal routes under `/v1/deliveries`:

- GET collection, `/:id`, `/:id/versions`, `/:id/artifact`.
- POST collection, `/:id/authorize`, `/:id/dispatch`, `/:id/links`, `/:id/withdraw`, `/:id/expire`.

Callback: POST `/v1/delivery-events` with authenticated provider signature. Recipient endpoints: GET `/v1/recipient-delivery` and POST `/v1/recipient-delivery/actions`, using a bearer capability with no session cookies. The `/sign` web entry hosts the portal. Internal reads require deliveries:read and the existing proposal/estimate/inspection/customer/property read grants; actions additionally require deliveries:create, authorize, dispatch or withdraw. Export requires deliveries:export. Internal mutations retain cookie/CSRF, Idempotency-Key and positive If-Match checks. Recipient actions use capability authority and idempotent keys; callbacks use verified provider authority/event IDs. Current internal grants and branch visibility apply on receipt replay.

## Persistence, recovery and evidence

Additive migrations 008 and 009 add delivery, immutable delivery_version/receipt, delivery_outbox, transient delivery_link and immutable synthetic_delivery_effect. Readiness now verifies 33 scoped forced-RLS tables and denies runtime modification of audit/version/receipt/provider-journal records. Every business command and accepted event appends a hashed full snapshot plus receipt atomically. Explicit sources and artifact bytes remain immutable across those versions.

Coherent exported-snapshot recovery includes delivery sources, bytes, versions, receipts, normalized outbox effects and the synthetic provider journal. It verifies artifact regeneration, exact byte hashes, prepared-source hashes/links, contiguous history, latest-current equivalence, receipt linkage and journal/outbox binding. Restore clears recipient capabilities and transient login sessions and releases interrupted leases; stable effect keys and retained evidence survive. The fixture restored two envelopes/eight revisions, reproduced their artifacts, replayed a prior dispatch and dispatched the separately retained pending effect without restoring old recipient access.

Verification: 46 API tests and 28 existing application tests passed; actual Chrome checks 15/15; build 1605 modules with delivery/recipient chunks loaded separately. Evidence: [summary](phase2e-verification.json), [browser](phase2e-browser-verification.json), [restore](phase2e-restore-verification.json), [preservation](phase2e-preview-preservation.json), [login/accounting](phase2e-preview-login.json), [public build scan](phase2e-public-build-scan.json). Browser coverage includes lost create/authorization/link/signature/decline responses, durable lookup after restart, customer projection, consent, mobile, expiry/revocation, filters, grant/branch changes, session expiry and accounting access.

A fresh independent reviewer found four issues: declined-response confirmation, aged duplicate callback replay, provider identity across restarts and uncertain effect reconciliation after closure. All were fixed and regression-tested; the reviewer confirmed all four and found no new material issue. Additional tests prove no new effect can be created for a closed delivery and cover reconciliation after expiry and source supersession.

The preserved preview received additive migrations with no fixture reset or inserted business examples. Canonical, private document bytes/history, CRM, estimate and proposal hashes match the pre-update capture. Inspection preservation additionally matches the retained earlier inspection-containing baseline; the report identifies that baseline explicitly. Admin/admin login, delivery readiness gate, logout and accounting Financials passed. Accounting remains at `/demo`.

## Remaining gates

Live provider selection/access, delivery/signer identity verification, accepted contract terms and applicable legal requirements, production key/webhook operations, offsite recovery and real-data acceptance remain open. Synthetic artifacts/signatures cannot authorize a real company contract or cutover. QuickBooks/AccuLynx remain current systems. Next scope: [Phase 2F accepted-contract and job-conversion foundation](PHASE-2F-NEXT-SLICE.md).
