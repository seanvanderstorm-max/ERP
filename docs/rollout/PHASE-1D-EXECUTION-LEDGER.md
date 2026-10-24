# Phase 1D execution ledger

October 17, 2026. User authorized proceeding with the protected RoofUs interface using the prior next-slice scope. Execute inline with the established test-first and independent review workflow.

## Contract and plan

1. Implement an in-memory same-origin API client with session/CSRF handling, preserved command retry keys, revision checks and safe errors; demonstrate missing behavior with tests first.
2. Add same-origin serving of the built UI to the operational API, plus optional explicit loopback Vite proxy. Unknown API paths must remain JSON 404 responses.
3. Integrate protected customer/property/job lists and creation, job detail/edit conflicts, private document uploads/version history/download/retirement, permission filtering and logout. Preserve approved RoofUs branding/search/navigation/mobile behavior.
4. Make the protected interface the default entry. Preserve the original sample accounting app at /demo. No failed authenticated request may fall back to sample data.
5. Exercise the built UI in a real browser against PostgreSQL and a test-only OIDC issuer. Verify persistence/restart, access denials, expiry/revocation, CSRF, quarantine, upload limits, retry/conflict behavior, keyboard/mobile and private-data isolation from browser storage/build output.
6. Obtain fresh independent read-only review, fix concrete findings, record evidence and remaining full Phase 1 acceptance gates.

## Rulings

- The chosen external identity provider remains undecided. Test issuer, scanner adapters and bootstrap identities live only under tests and are never bundled or selected by production startup.
- Production serves only fixed SPA entry paths, validated asset filenames and the brand icon from an explicitly configured built public root. The API has no general SPA fallback for /auth or /v1.
- Canonical data, CSRF tokens, files and pending requests live in memory only. Existing localStorage belongs exclusively to the separate accounting demo and is never read or updated by protected components.
- An uncertain mutation retains its exact in-memory payload and key for explicit retry. A 409 requires refresh and review; stale edits are never automatically reapplied. Session failure clears private rendered data, selections, files and forms.
- No actual identity/scanner acceptance, production TLS/proxy operation, live data, external accounting integration, deployment or full Phase 1 release is implied.

## Evidence

- RED/GREEN: missing transport behavior, late-session response handling, account-switch draft isolation and bodyless mutation headers were demonstrated by focused failing tests then verified. Four client scenarios now pass.
- Browser used real PKCE/OIDC redirects, server sessions and PostgreSQL; a response was dropped after a customer committed, and retry reused its key without a duplicate.
- Accessible select labels were corrected from browser feedback. Review found a non-ASCII filename could be misclassified as an uncertain network failure; client validation now returns a recoverable 400 and the picker remains editable.
- Test restart management explicitly closes test connections before restarting the marked cluster and uses bounded process calls. Application/session/record/document persistence was then demonstrated in the browser. No production graceful-drain claim.
- 26 root tests, 18 API/recovery/web tests, both builds and 29 browser checks passed. Screenshots inspected at 1440px and 390px; centered brand, mobile drawer/search/Escape and no horizontal overflow confirmed.
- Independent review and follow-up completed with the filename finding fixed and no important residual issue. Public build scanned for actual database URL values, private fixture data, test subjects and source maps; browser local/session storage remained empty during protected workflow.
- [Delivery](PHASE-1D-IMPLEMENTATION.md), [verification](phase1d-verification.json), [browser evidence](phase1d-browser-verification.json), [next CRM planning slice](PHASE-2A-NEXT-SLICE.md).
- Retained explicit loopback-only synthetic preview for review. Stop it before running fixture-resetting database tests. Actual company identity/scanner/operations acceptance remains open; no deployment or live exchange.

