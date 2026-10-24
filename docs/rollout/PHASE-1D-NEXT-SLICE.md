# Phase 1D — protected RoofUs interface

October 17, 2026 proposal, now implemented and verified in synthetic development. See [delivery and remaining gates](PHASE-1D-IMPLEMENTATION.md), [execution ledger](PHASE-1D-EXECUTION-LEDGER.md) and [verification](phase1d-verification.json). No production release claim.

Integrate the approved RoofUs design with server-owned identity, canonical customers/properties/jobs, and private documents. Preserve the centered RoofUs wordmark, top-right search, right navigation, responsive drawer and keyboard behavior. Keep the existing synthetic finance demo clearly separated from the operational workspace until authoritative accounting integration is accepted.

Add explicit signed-out, loading, permission-denied, session-expired, failed-request and conflict states. Resolve workspace scope and permissions from the authenticated API. Do not persist session tokens, CSRF secrets, real customer records or private document bytes in localStorage or public build output. Handle current session grants and expiry; hide unavailable actions while retaining server-side enforcement. Never substitute sample records when an authenticated request fails.

Deliver the first browser vertical slice: login, scope resolution, customer/property/job creation and retrieval, revision conflict handling, document upload/version history, quarantine status, approved attachment retrieval and retained retirement. No clean-file claim is permitted without a configured scanner. Retain immutable IDs, idempotency on retries and exact current If-Match values.

Use a same-origin API arrangement with explicit development configuration and a production TLS/proxy contract. Browser integration tests may use a controlled local issuer and synthetic database, clearly labeled. Do not ship a production login bypass, a public synthetic issuer or embedded identity credentials.

Verify the actual browser workflow, keyboard/mobile behavior, wrong company/entity/branch access, CSRF failure, expired/revoked sessions, upload limits/quarantine, retry conflicts and data surviving application/database restart. Recheck public build artifacts for private data/configuration. Record synthetic evidence separately from external identity/scanner acceptance and company pilot sign-off.

The full Phase 1 release gate still requires accepted business scope, real team assignments, external provider acceptance, scanning/storage/retention operations, coherent recovery and protected UI acceptance. Subsequent CRM/estimating work can then proceed from that stable foundation.
