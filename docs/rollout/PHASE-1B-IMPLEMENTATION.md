# Phase 1B — provider-neutral identity foundation

October 16, 2026. Implemented and verified in synthetic development. External identity-provider acceptance remains open; the sponsor chose to keep the provider undecided.

## Delivered behavior

- Authorization-code OIDC with S256 PKCE, browser-bound state, nonce, one-time five-minute login attempts, signature validation, exact issuer, audience, expiration and required ID token checks. RS256 is the supported signing algorithm for this increment.
- Explicit issuer/client/origin configuration. Optional confidential client secret; public PKCE clients also supported. Discovery and provider traffic require HTTPS; explicit nonproduction loopback HTTP is available for development only. Provider redirects during backend fetch are refused.
- Opaque random sessions, hashed in PostgreSQL, HTTP-only cookies, SameSite=Lax, eight-hour absolute and thirty-minute idle expiry. HTTPS origins use Secure, host-only `__Host-` cookies. No provider access/refresh tokens are persisted.
- Membership assignment by exact issuer and subject, with stable internal actor UUID, one assigned tenant/entity, explicit branch IDs and action grants. Every request resolves current grants and active branches. Headers and payloads cannot supply authority. No self-registration, email linking or universal administrator grant.
- Origin and CSRF checks for authenticated mutations, logout, request throttling, no-store responses, safe errors, and append-only login/logout/provision audit. Cookie and bearer authentication cannot be mixed.
- Migrations preserve P1A records and RLS. Runtime cannot provision/change membership or change/delete authentication audit. Readiness checks identity tables and role restrictions when identity is enabled.
- Recovery clears transient sessions and login attempts in the isolated restore target before command replay. It preserves canonical records, business audit and source sessions.

## Configuration and operation

Choose/register an OIDC authorization-code client with callback exactly `<ROOF_AUTH_ORIGIN>/auth/callback`. Configure issuer, client ID, and optional secret privately using the [environment example](../../services/roof-api/.env.example). Match the issuer string exactly, including any trailing slash. No provider account or application registration was created by this work.

Run operational migrations with the owner connection, then run the API with only runtime credentials and identity configuration. Default standalone startup fails closed. The API binds loopback; production will require a configured same-origin HTTPS proxy and deployment review. The React preview continues to use synthetic browser-local state until P1D integrates the protected UI.

The operator may provision one explicit assignment from a private JSON file:

```json
{
  "issuer": "https://YOUR-EXACT-ISSUER",
  "subject": "EXACT-PROVIDER-SUBJECT",
  "tenantId": "EXISTING-TENANT-UUID",
  "entityId": "EXISTING-ENTITY-UUID",
  "branchIds": ["EXISTING-ACTIVE-BRANCH-UUID"],
  "grants": ["scope:read", "customers:read", "properties:read", "jobs:read"],
  "operator": "NAMED-OPERATOR",
  "reason": "APPROVED-ASSIGNMENT-REASON"
}
```

From `services/roof-api`, run `npm run identity:provision -- PRIVATE-JSON-PATH`. Placeholder UUIDs above are intentionally invalid. The command requires owner access, validates branches against the assigned entity, rejects unknown fields/actions and duplicates, and writes membership plus audit in one transaction. It does not elevate an existing account. Allowed grants are explicit operating-record actions and `records:export`; payroll/treasury actions are absent.

Routes are `/auth/login`, `/auth/callback`, `/auth/session`, and POST `/auth/logout`. A successful callback redirects to the authenticated session endpoint. The same-origin session response supplies the CSRF token for an `X-CSRF-Token` header. No arbitrary return URL is accepted. Logout revokes the current session in the database and clears the cookie.

Deactivation and permission/branch reassignment are owner-controlled database operations in this slice; a team-administration interface is not delivered. Setting `disabled_at` denies subsequent requests; revoking a session, or changing grants/branches, takes effect on subsequent authenticated requests. Already in-flight work may complete under the permission snapshot resolved at its start. Controlled administration workflows and additional audit detail for later membership edits must be designed before handing those operations to company administrators.

## Verification and remaining gates

[Machine-readable evidence](phase1b-verification.json) records the fresh checks. The protocol peer is a test-only loopback server that verifies PKCE and signs tokens using real RSA keys. Negative tests cover issuer/audience/nonce/expiration/signature failures, wrong state, consumed and expired attempts, unassigned users, CSRF/origin failures, invalid tenant claims, revoked grants before receipt replay, deactivated accounts, session expiry/logout, cross-company access, active-branch changes, rotation to a prepublished signing key, and runtime privilege restrictions. Sessions survive application adapter restart. The recovery test directly queries the restored database to confirm zero transient authentication rows and an unchanged source session.

Confirmed: local implementation, cryptographic protocol tests, real PostgreSQL integration, regression tests and independent read-only review. Not verified: a selected external provider, deployed TLS/proxy operation, production scale, real team assignment, external single logout, MFA/step-up policy, or protected browser UI. Provider logout is separate from RoofUs session logout; subsequent login may reuse an existing provider session. No full Phase 1 release or real-data approval is implied.

Next technical slice: [P1C private documents and recovery](PHASE-1C-NEXT-SLICE.md). External-provider acceptance remains an open P1B gate alongside that work.
