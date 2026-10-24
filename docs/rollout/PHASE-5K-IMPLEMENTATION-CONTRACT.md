# Phase 5K — JobNimbus read-only extraction harness

Implements steps 1, 2 and 4 of `JOBNIMBUS-EXTRACTION-AND-DUCKDB-PLAN.md` (access, read-only probe, immutable export) for the operator's own account. No import, posting or JobNimbus write.

## Accepted behaviors

1. Only HTTP GET is issued, and only to the catalog of endpoints that two independent open-source connectors confirm (Airbyte `source-jobnimbus`, PostHog warehouse source): `/contacts`, `/jobs`, `/tasks`, `/activities`, `/files`, `/v2/estimates`, `/v2/invoices`, `/payments`, `/budgets`, `/v2/products` (`results` list with `from`/`size` offset paging), plus `/account/users` (`users`) and `/account/settings` (a single document).
2. The key is read from `JOBNIMBUS_API_KEY` or `.private/jobnimbus/api-key.txt`. It is sent only to `https://app.jobnimbus.com/api1` (loopback is allowed for tests) and is never written, logged or returned.
3. Raw response bytes are saved unchanged under `.private/jobnimbus/runs/<run>/pages/`, with a SHA-256 manifest. One normalized envelope per record (`sourceSystem`, `family`, `sourceId`, `recordSha256`, `raw`) is written to `records/<family>.jsonl`.
4. Each family ends with one explicit status: complete, zero_records, permission_blocked, unauthorized, not_available, rate_limited, network_error, partial_offset_window (10,000 offset limit), count_mismatch, unexpected_shape or unparseable_response. The run is `complete` only when every family is complete or zero_records.
5. 429 and 5xx responses are retried with bounded backoff that honors Retry-After. Other 4xx responses are not retried. Requests are sequential, with a 250 ms gap.
6. A resumed run reuses saved pages whose hash matches and never refetches them.
7. `.private/` is excluded from git and from the deploy bundle. Extracted data never leaves the laptop.
