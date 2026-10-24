# Phase 1B — next-slice design proposal

October 16, 2026. Original proposal, now implemented in synthetic development. See [implementation and open provider gate](PHASE-1B-IMPLEMENTATION.md) and [execution evidence](phase1b-verification.json). No production login claim.

## Outcome

Replace P1A's test-only identity boundary with real provider-backed login, server-owned sessions, and current database grants. Use the existing `Authenticator` and `RequestContext` interfaces; keep canonical-record commands and RLS unchanged.

## Proposed scope

- OpenID Connect authorization-code flow with PKCE and validated state/nonce, using an explicitly configured issuer/client/redirect URI.
- Provider key/issuer/audience/signature/time validation; no shared development bearer token or client-supplied tenant authority.
- HTTP-only sessions with configured secure cookie policy, expiry, logout, revocation, and CSRF protection for cookie-authenticated mutations.
- Database-owned membership, entity/branch access and action grants resolved on each request; deactivation/revocation applies before receipt replay as well as new commands.
- Minimal administrator bootstrap with explicit operator scope and audit; no universal administrator bypass of payroll/treasury permissions.
- Route-level rejection tests across record, scope, export, and later file interfaces, including expired sessions, wrong issuer/audience, key rotation and revoked grants.

The company's existing identity provider is not yet confirmed. Implement an issuer-neutral interface and use a controlled test issuer for cryptographic protocol tests; connecting an actual configured provider is a separately recorded verification step. A simulated issuer alone must not be labeled a production login integration.

## Dependencies and acceptance

Select or supply an actual OIDC provider/client configuration before claiming a real external login. Confirm pilot users, legal entity/branch assignments, administrator owner, and session policy. No paid tenant, external account, or credential rotation is implicitly authorized.

Accept P1B only when configured provider login succeeds; logout/revocation removes access; client body/header cannot alter tenant or grants; independent users cannot access another branch/entity; and source/receipt/audit operations retain existing correctness. P1C private documents/recovery and P1D protected UI remain necessary before the full Phase 1 real-data pilot.
