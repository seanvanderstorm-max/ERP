# Phase 5C — shadow ledger and controlled journal posting

Implemented in local synthetic development for the US/Texas pilot. QuickBooks remains authoritative. The shadow ledger is explicitly separate and unreconciled; it does not establish real-company AP/GL, opening balances, payment, tax filing, credit application or QuickBooks effects. Production remains unreleased.

## Delivered workflow

**Shadow ledger** adds Posting policies, Posting requests, Reversals and Replacements, plus shadow trial balance, account activity and AP tie-out. Policies pin exact independently accepted profile/chart/open-period versions, private authority evidence and an explicit synthetic enablement declaration. Disabled policy drafts cannot authorize posting. The runtime additionally requires ROOF_SHADOW_POSTING=synthetic_only and the actual marked loopback synthetic database. The preview runner opts in only after checking its synthetic marker; no posting policy or journal fixture is inserted there.

Posting requests select the exact current independently accepted bill/credit version, posting policy, accounting date and private proof. Each review and post reproduces current source preparation, clean document evidence, explicit tax/basis/accounts and open-period lineage. Proposed line amounts cannot be supplied by clients. Account/component, original cost source, vendor, job, branch and allocation/line identities are retained. Compact immutable version/hash references avoid copying nested source packets into every journal. An independently reviewed request remains unposted until a permitted actor explicitly acknowledges its exact hash and posts it.

The shared entity mutation lock, current membership intersection, stable command keys and database uniqueness serialize concurrent source/version admission. Immutable root/version/receipt writes and journal insertion commit together; a history-write failure rolls back the journal as well. Runtime can insert/read journals but cannot update/delete journals, versions or receipts. Posted requests cannot be edited, reopened or voided. Accepted nonposted evidence may be explicitly revised and independently reviewed again.

## Corrections and reporting

A reversal is a new independently reviewed request referencing the original/replacement journal; it exchanges exact debit/credit lines and preserves original dimensions. It uses an explicitly selected current open period and compatible current chart accounts, including after a revision of the same chart. Original evidence stays immutable. A replacement requires a retained reversal and a new accepted version of the same payable. Unique original source, non-reversal source/version and reversal/replacement target indexes prevent double admission. Cash/inventory/payroll recognition, account migration and real book cutover are not inferred.

Reports derive movements and net debit/credit trial balances from actual shadow lines using whole-cent BigInt arithmetic. AP journal control movements are independently compared with immutable retained payable totals for active, unreversed journals. Reversed-but-unreplaced or newly accepted-but-unposted payable versions remain visible in the unposted count. Missing openings and unreconciled statements are explicit, including when trial balance balances. No synthetic shadow number is presented as a real-company account balance.

## Access, persistence and recovery

Migration 027 adds shadow_record, shadow_version, shadow_command and shadow_journal: 86 forced-RLS scoped runtime tables. Protected /v1/shadow-ledger routes expose compact source choices/list records, details/history, explicit command actions, reports/settings and private audit JSON. Grants shadow:read/write/submit/review/post/export supplement existing financial entity/branch authority and source/private permissions. CSRF, exact If-Match revision, stable keys, separate reviewer and exact-hash acknowledgment guard mutations. Pending saves retain the same retry key; edits remain locked while the outcome is uncertain. Loading hides editable content until the current response is ready.

Recovery validates each immutable root/version/command, real private bytes and source version/hash against retained history. It reproduces original/credit/reversal/replacement lines and accounting constraints without requiring historical sources to remain current. Journals must match their actual accepted request and posted version/receipt. One exported PostgreSQL snapshot covers shadow and all prior manifests plus pg_dump. Restore checks exact histories/journals and original posting replay without duplicating a journal.

The independently reviewed implementation corrected two issues before completion: compatible chart revisions no longer strand reversals, and reports track current active source versions rather than treating a source as posted forever. Recovery validation mirrors the same target/account compatibility rules.

## Evidence and remaining gates

Final verification: **301 API/database/recovery tests + 29 application tests = 330 passing**, including nine shadow checks. All seven Chrome workflow groups passed with no page errors, plus the separate 250-version/100-row lazy-history browser scenario. API/UI builds passed (1625 UI modules); 53 public files scanned; 86 scoped runtime tables. Coherent shadow restore and original post replay matched; preview preservation hashes match with zero shadow fixtures inserted.

[Verification](phase5c-verification.json), [Chrome workflow](phase5c-browser-verification.json), [restore](phase5c-restore-verification.json), [preview preservation](phase5c-preview-preservation.json), [preview login](phase5c-preview-login.json), and [public output boundary](phase5c-public-build-scan.json). Focused integration tests and complete regression results are recorded in the verification file. Chrome uses isolated port8788/test database; the preserved preview remains http://127.0.0.1:8787/workspace, synthetic admin/admin. Sample accounting remains at /demo.

Payable history also now mounts retained Facts only when expanded, with a reusable lazy disclosure component and a 250-version/100-row browser scenario. Full private evidence export remains available. No preview business/private/audit records were reset or replaced. No deployment, external sending, payment, tax filing or QuickBooks write was activated.

Production identity/scanning, real company/controller acceptance, explicit opening balances/reconciliation, performance at pilot scale, unsupported recognition contracts, provider access and full pilot acceptance remain open. Next proposed development: [Phase 5D customer billing and receivables preparation](PHASE-5D-NEXT-SLICE.md).
