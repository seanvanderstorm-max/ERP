# Phase 1B execution ledger

October 16, 2026. User authorized the next phase after RoofUs visual adoption and selected provider-neutral identity.

## Contract and plan

Deliver an OIDC authorization-code/PKCE adapter, durable login attempts and opaque sessions, current database memberships/branches/action grants, CSRF-protected mutations, logout, explicit operator bootstrap and append-only authentication audit. Preserve P1A canonical records, RLS, receipt replay rules, accounting calculations and RoofUs design. Do not provision an external identity account or claim production login readiness.

1. Write protocol/session/permission tests and observe the absent behavior.
2. Add ordered auth migration and operator-only membership bootstrap.
3. Implement OIDC adapter using maintained protocol library and strict configuration.
4. Integrate cookie authentication and auth endpoints; retain explicit injected P1A test adapters.
5. Run controlled issuer, real PostgreSQL and regression suites; review the integrated change and repair findings.
6. Record evidence and next-phase gates.

## Rulings

- One membership per issuer/subject in this increment, assigned to one tenant/entity with explicit branches and actions. No self-registration, email-based linking, wildcard administrator, or client-selected tenant. Multiple memberships/scope switching require a separately designed workflow.
- Runtime may read membership assignments but cannot create/change them. An owner-run, explicit JSON bootstrap validates scope and allowed actions and appends audit atomically. Application runtime credentials are the trusted backend boundary, as in P1A.
- Session lifetime is eight hours absolute and thirty minutes idle. Login attempts last five minutes. Tokens are opaque, hashed at rest, never returned in response bodies; provider tokens are discarded after validated login. A CSRF token is returned only from the same-origin authenticated session endpoint.
- External provider is undecided. Cryptographic tests use only an ephemeral loopback issuer. External provider acceptance remains open.
- Work proceeds inline in the existing checkout. No commit, push or deployment is part of this request.

## Evidence

- RED: the new fallback-login contract failed with HTTP 404 instead of the required fail-closed 503. Initial sandbox database access failures were environmental and were not treated as feature evidence. Tests then used the existing isolated loopback cluster.
- GREEN: both identity scenarios passed against real RSA-signed protocol exchanges and PostgreSQL; expanded negative checks include state/nonce/issuer/audience/signature/expiry, session expiration/logout, live grant removal before receipt replay, branch reassignment, other-company denial, throttling and HTTPS cookie policy.
- RED/GREEN recovery: restored-session invalidation was absent; added target-only credential clearing and verified actual restored tables are empty while the source session remains.
- Fresh integrated checks: 13/13 API tests, 22/22 ledger tests and root production build passed.
- Independent read-only review of identity implementation and recovery follow-up found no important actionable gaps.
- Implementation and evidence: [P1B delivery](PHASE-1B-IMPLEMENTATION.md), [verification JSON](phase1b-verification.json). External provider remains undecided and unverified.
- No company identity accounts, provider registrations, deployment or live-data exchanges were created.

