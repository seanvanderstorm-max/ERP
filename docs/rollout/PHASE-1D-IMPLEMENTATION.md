# Phase 1D — protected RoofUs interface

October 17, 2026. Implemented and verified with synthetic identities, canonical PostgreSQL records, private documents and a controlled local OIDC issuer. Full Phase 1 real-data acceptance remains open.

## Delivered workspace

The default entry and `/workspace` now open the protected operational interface. `/demo` retains the separate accounting sample. Failed or unauthorized operational requests never load sample records, ledger state or invented business totals. Both interfaces retain centered RoofUs branding, top-right search, the right navigation rail and mobile drawer.

The protected workspace provides:

- Session verification, explicit sign-in and sign-out, scope resolution, loading/empty states, restricted-access and unavailable-service states, and session-expiry recovery.
- Authorized customer, property and job lists and creation. Properties keep ZIP codes as strings; job creation selects an actual permitted customer, its property and an assigned branch. Stable IDs come from the API.
- Job detail/edit controls using current If-Match revisions. Stale changes show a conflict and require explicit refresh/review. They are never silently reapplied.
- Private document uploads, version selection and immutable history, quarantine/rejection display, approved attachment retrieval, and retirement with retained history. Default standalone uploads remain quarantined because no scanner has been configured.
- Current access/session details and controls filtered by server grants. The backend still enforces every action, job relationship, branch and file check.
- Search across the permitted job list, responsive layouts, focus movement, keyboard search, mobile drawer trapping and Escape restoration.

The UI loads bounded pages from authorized list endpoints and refuses to present a silently truncated list. Larger workspaces will need server-side search/filtering and list virtualization; those scale behaviors have not been claimed here. The current search field searches loaded permitted jobs. Full customer-wide search and entity switching remain later workflow design.

## Privacy, retries and authority

Canonical records, pending form/file data and CSRF values stay in memory. Protected components do not read or write localStorage or sessionStorage. The accounting demo uses its own existing synthetic storage only when `/demo` is mounted. An authenticated request failure never substitutes that demo state.

An uncertain create/upload keeps its exact payload/file and original idempotency key for an explicit retry. The browser test deliberately commits a customer on the server, drops its response and retries; only one customer exists afterward. Invalid filenames/types/sizes fail recoverably before transport, rather than locking an upload into an uncertain retry. Bodyless logout and retirement requests omit JSON content type.

The API client pins subject, tenant and entity to its verified session. If another tab/account changes the browser session, a pending draft is rejected and cleared before it can be submitted into the new company. Responses finishing after the client session is cleared cannot repopulate private UI state. Network calls have a thirty-second timeout; uncertain writes keep their original key.

Workspace refresh revalidates scope and permissions and clears old selections and forms. Active users also have a session/grant check on focus and at thirty-second intervals while recently active. Checks stop after a minute without input, so an untouched tab does not indefinitely renew idle sessions. Already rendered data can remain until the next check/request; server-side revocation is enforced on each authenticated request. This is not a push-notification or instantaneous client revocation claim.

Session expiry removes private records, selections, documents and form/file controls from the rendered screen. Permission changes remove unavailable actions; denied/unavailable data loads clear prior lists. A sign-out failure is reported explicitly; the UI does not claim the server session was revoked without confirmation.

## Same-origin serving and development

The operational server optionally serves the built UI when `ROOF_WEB_ROOT` is an explicit absolute directory containing `index.html` and `assets`. Its successful login callback then redirects to `/workspace`; API-only operation continues to redirect to `/auth/session`. No request-controlled return URL exists.

Public routes are fixed SPA entries, the brand icon, validated public asset filenames, and the already published demo documentation/template/proposed SQL. Private project directories, dotfiles and unknown `/auth` or `/v1` paths are never served by an SPA fallback. Source maps remain disabled.

For a real provider-backed deployment: build the root app, set the private runtime database and OIDC configuration, configure `ROOF_WEB_ROOT`, and run the operational API. The API still binds loopback; a same-origin HTTPS reverse proxy, production secrets, provider/scanner acceptance and release review remain required. Nothing was deployed during this phase.

For Vite development/preview, optional `ROOF_API_PROXY=http://127.0.0.1:8787` proxies `/auth`, `/v1`, `/health` and `/ready`. Only explicit loopback HTTP origins are allowed. Configure the backend `ROOF_AUTH_ORIGIN` to the browser's origin so redirects, cookies and CSRF checks agree. `ROOF_API_PROXY` is server configuration, not a VITE-prefixed client credential. An unconfigured standalone Vite preview shows an unavailable workspace instead of pretending to authenticate.

## Verified synthetic preview

The historical test-only runner `services/roof-api/tests/browser/verify-workspace.mjs` requires `ROOF_BROWSER_SYNTHETIC=roof_phase1d_synthetic`. Since P2A, fixture setup additionally requires the isolated `roof_phase2a_test` configuration loaded from `.local/test.env`; the preserved preview database is refused. This historical suite binds port 8787 and restarts the local cluster, so stop the preview before using it. The current CRM suite uses a separate port 8788 without restarting the cluster. The preserved preview now uses `serve-preview.mjs`, which never resets fixtures. No test issuer/runner is imported by production startup or included in the web build.

The runner supports an explicit `ROOF_KEEP_SYNTHETIC_PREVIEW=true` option after successful verification. The retained preview is a synthetic development aid with a controlled test login, never a company identity provider. It must not receive live company data. The entity name visibly identifies the synthetic company. Stop the runner before resetting shared test fixtures or running database suites against it.

Browser automation uses an externally supplied Playwright module/Chrome runtime, with defaults matching this workstation; the module path and browser executable can be overridden with `ROOF_PLAYWRIGHT_MODULE` and `ROOF_CHROME_PATH`. The test requires a built root app, compiled API tests, and PowerShell 7 for the marked database restart check. Restart verification closes the test server's connections after accepted operations, restarts the local cluster, and verifies persistent sessions/records/documents after reconnecting. It does not claim graceful production draining under load.

## Evidence and remaining gates

[Verification JSON](phase1d-verification.json), [browser evidence](phase1d-browser-verification.json), and [execution ledger](PHASE-1D-EXECUTION-LEDGER.md) record fresh results. There are 26 root ledger/client tests, 18 API/recovery/web tests and 29 separate browser acceptance checks. The browser covers login, canonical creation, lost-response retry, filename/size errors, missing CSRF, conflict review, quarantine, controlled clean-fixture download, retained retirement, version append, application/database restart, grant/branch/company/entity denials, account switching, expiry, service outage/recovery, logout, public-path isolation, storage/build privacy, mobile/keyboard and the separate sample demo. Desktop/mobile screenshots were inspected.

The controlled clean fixture exercises download wiring only. It is not evidence of actual malware detection. No external identity provider, scanner deployment, production TLS/proxy, production storage sizing, live-data business acceptance or controller-approved accounting cutover has been verified. Full Phase 1 remains unreleased pending those gates and pilot sign-off.

Next planning slice: [P2A CRM foundation](PHASE-2A-NEXT-SLICE.md). Its synthetic development can be planned independently; live rollout must honor the remaining Phase 1 gates.

Implementation references: [Fastify static-file plugin](https://github.com/fastify/fastify-static), [Vite server proxy](https://vite.dev/config/server-options#server-proxy), [Vite preview proxy](https://vite.dev/config/preview-options#preview-proxy).

## Local preview login update

The sponsor requested username `admin` and password `admin` for the synthetic preview. The test-only issuer now supports an interactive form, and the record-preserving `tests/browser/serve-preview.mjs` launcher enables it. This launcher verifies the marked loopback database and does not reset saved records. Production startup and the company identity-provider boundary are unchanged. A wrong password is rejected; browser sign-in, retained records and logout were verified. See [targeted evidence](preview-login-verification.json).
