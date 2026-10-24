# RoofUs — two-person completion plan and KPI scorecard

Prepared October 22, 2026. Planning proposal based on the current repository, not a measured delivery commitment. The sponsor confirmed administrator access to their own JobNimbus account. No JobNimbus export has yet been executed.

## The outcome to measure

**Primary KPI: independently accepted pilot work packages per week, with zero critical release-gate failures.** Initial target: two accepted packages per week after the two-week baseline. A package counts only after its observable workflow, relevant tests, current access checks, recovery implications, documentation and reviewer acceptance are complete. Generating code, adding screens, passing more tests or uploading website assets alone does not count as a released workflow.

Track two distinct finish lines:

1. **Texas single-company pilot:** a hosted protected service, real permissions/private-file controls, reconciled migration, usable roofing workflows, tested recovery and accepted QuickBooks handoff. QuickBooks remains authoritative. This plan's first forecast covers this scope.
2. **Complete master ERP:** full applicable banking/payment/payroll, insurance/commercial/WIP, advanced inventory/service/warranty, multi-entity, AI and commercial SaaS/localization gates from P6–P11. These are not completed by reaching the pilot. They require a separately sized backlog and provider/business acceptance.

Current evidence: synthetic development through P5G, 346 API plus 29 application tests at the October 21 checkpoint, eight P5G browser groups, local restore verification, a separately deployed static demo and no hosted protected API. These are historical verified facts. Overall production completion percentage, measured developer throughput and JobNimbus record population are **not yet established**.

## Team and capacity assumptions

| Responsibility | Person A — platform/accounting lead | Person B — workflow/data lead |
|---|---|---|
| Primary delivery | API, PostgreSQL, access/identity, exact financial controls, deployment/recovery | UI/mobile, customer/job workflows, JobNimbus extraction/mapping, usability and training |
| Required second responsibility | Review B's migration transformations, permissions and release evidence | Review A's observable workflow, concurrency/recovery cases and financial previews |
| First two weeks | Hosted architecture, role model, financial cutover boundary, recovery plan | JobNimbus inventory/export samples, field mapping, pilot acceptance examples |
| Weekly deliverable | One accepted package, plus review of B's work | One accepted package, plus review of A's work |

Assume two technically capable full-time people at 40 hours/week each: **80 gross hours/week**. Plan **60 delivery hours/week**, reserving 20 for coordination, interruptions, operator support and uncertainty. Package estimates include normal implementation/review/testing/documentation. Do not count AI-generated work as independently verified capacity. Reserve company-owner/controller input of approximately 2–4 hours/week; that business acceptance is an external dependency, not a third full-time developer.

If the second person is primarily an owner/operator rather than a developer, use about **35–40 delivery hours/week**, assign engineering implementation accordingly and recalculate the forecast. Do not hold a one-developer team to the two-developer output target.

## The weekly scorecard

All targets below are proposed operating thresholds, not existing measured results. Start every unmeasured metric at “not measured”, not green. A missing denominator or no production exposure is “N/A”; it is not 100% success.

| KPI | Exact measurement | Initial target / release gate | Owner |
|---|---|---|---|
| Accepted delivery | Packages satisfying the complete acceptance contract in the week | Target 2/week after baseline; split packages exceeding 40 delivery hours | Both |
| Forecast reliability | Accepted Monday-committed packages / all Monday-committed packages | ≥80% over rolling 4 weeks; show unplanned work separately | A |
| Cycle time | Start-of-active-work to independent acceptance, including blocked/review time | P85 ≤10 business days; report active and blocked time separately | Both |
| Work in progress | Active implementation packages plus packages waiting for review | Maximum 2 active packages for the team, plus 1 shared release/review item | Both |
| Review delay | Review requests receiving substantive feedback within 1 business day / eligible requests | ≥90%; do not let the author self-accept financial work | Both |
| Critical release defects | Open defects capable of losing data, bypassing authority, duplicating effects or corrupting money | **0 at release**; severity is agreed, not downgraded to meet target | A |
| Rework | Hours fixing previously accepted package defects / delivery hours | ≤15% rolling 4 weeks; establish the actual baseline first | Both |
| Financial reconciliation | Absolute difference in integer cents for agreed source/control totals, grouped by currency and cutoff | **0 unexplained cents** for released financial populations; preserve timing/classification exceptions explicitly | A + controller |
| Migration accounting | Imported + quarantined + explicitly excluded source IDs / independently inventoried in-scope source IDs | **100% accounted for**, with each ID in exactly one category | B |
| Migration release completeness | Verified imported eligible records / agreed eligible source population | ≥99.5% overall for pilot proposal; **100% of critical active-job/financial records**, or defer the affected scope | B |
| Relationship integrity | Released child records with valid mapped parent and source IDs / released child records | **100%**; no orphan jobs, documents, invoice allocations or ledger links | B |
| Attachment integrity | Downloaded files with verified length/hash and source ownership / inventoried authorized attachment versions | ≥99.5% proposal; **100% critical signed/job/financial evidence** before affected workflow release | B |
| Authorization assurance | Passing cases / specified tenant/entity/branch/action/privacy/revocation test cases | **100% specified matrix**, with zero known bypasses; this is not proof of all possible security properties | A |
| Recovery readiness | Timed restore on an isolated target, then coherent manifests, private bytes and replay verified | Every release affecting persistence; proposed pilot RPO ≤24h and RTO ≤4h must be demonstrated | A |
| User workflow acceptance | Passed representative operator scenarios / agreed pilot scenarios | **100% critical scenarios**; remaining exceptions signed and bounded | B + owner |
| Pilot reliability | Successful requests / eligible measured protected-service requests, plus incident count | Proposed ≥99.5% during declared pilot service hours; publish exclusions and observation window | A |
| Response time | p95 of agreed interactive actions at a declared dataset size and concurrency | Proposed ≤2s at 25 concurrent users; establish a measured benchmark before release | A |
| Operability/handoff | Accepted packages with current runbook, schema/change note, rollback/recovery implications and evidence | **100%** | Both |

**Release blockers override the score.** Do not average a permission bypass, unexplained financial difference, missing critical attachment, failed restore or absent production identity into a green percentage. Test counts are useful regression evidence, not the primary productivity KPI.

## Pilot backlog: 24 bounded acceptance packages

This is a proposed release backlog, not a claim that existing foundations must be rewritten. Begin with a gap review and reduce/re-estimate a package when current code already satisfies its real release gate. Each package should have a named owner, one independent reviewer, an acceptance example, a release boundary and evidence links.

| ID | Package / accepted result | Lead | Provisional hours |
|---|---|---|---|
| G01 | Freeze pilot jobs/users/branches, required workflows and exclusions | Both | 20–30 |
| G02 | Hosted API/database architecture, environments, costs and deployment contract | A | 24–40 |
| G03 | Select/connect real identity; verify live roles, revocation and tenant boundaries | A | 24–40 |
| G04 | Private storage, actual scanner, retention and evidence permissions | A | 24–40 |
| G05 | Monitoring, secrets, backup/restore and operator incident runbook | A | 24–40 |
| G06 | JobNimbus access inventory, API/export capabilities and coverage matrix | B | 16–24 |
| M01 | Versioned customer/contact/job/property ID mapping and duplicate review | B | 24–40 |
| M02 | Notes/activity/custom fields and attachment ownership/privacy extraction | B | 24–40 |
| M03 | JobNimbus financial snapshots and QuickBooks crosswalk without duplicate posting | A | 24–40 |
| M04 | Resumable paginated extraction, source hashes, checkpoints and exceptions | B | 24–40 |
| M05 | Representative dry-run import with complete population reconciliation | Both | 24–40 |
| M06 | Repeat dry run, delta strategy, restore and cutover rehearsal | Both | 24–40 |
| O01 | Representative lead-to-job operational workflow using accepted company policy | B | 24–40 |
| O02 | Accepted takeoff method and measured quantities; manual review fallback or qualified provider | A | 24–40 |
| O03 | Versioned estimate/proposal/contract and authorized delivery/signature path | B | 24–40 |
| O04 | Purchase/receipt/discrepancy workflow; explicit manual or qualified supplier issuance | A | 24–40 |
| O05 | Crew scheduling, field capture, punch and closeout on actual pilot devices | B | 24–40 |
| O06 | P5H reconciliation/statement preparation and operator accounting handoff | A | 32–40 |
| R01 | Controller review of invoice/credit/receipt/unapplied/AR/job-cost controls | A | 24–40 |
| R02 | Confirm QuickBooks edition and tested authoritative handoff/reconciliation boundary | A | 24–40 |
| R03 | Permission, stale-source, concurrency, retry and negative workflow checks | Both | 24–40 |
| R04 | Operator UAT on a representative job set and migration exceptions | B | 24–40 |
| R05 | Training, support ownership, retention/export and incident rehearsal | B | 16–24 |
| R06 | Limited parallel pilot, observed issues and explicit go/no-go acceptance | Both | 24–40 |

Opening balances, real payment rails, supplier API sending and QuickBooks writes must not slip into this backlog as implied behavior. Where a pilot needs them, define an additional accepted package and update capacity/schedule. No spreadsheet or imported JobNimbus payment row automatically becomes an authoritative journal or verified collection.

## Phased forecast

**Working planning envelope: 16–24 weeks for a bounded single-company pilot**, assuming both people are technical/full time and owner/provider access arrives promptly. This is an estimate to validate, not a promise that the complete master ERP will be finished then.

| Window from actual kickoff | Focus | Exit gate |
|---|---|---|
| Weeks 1–2 | G01/G06 inventory and delivery baseline; G02 design begins | Explicit pilot scope, accessible data sample, agreed financial authority and measured package throughput |
| Weeks 3–6 | Hosted foundation and first complete migration slice | Protected service/private files usable; one contact–job–document chain traced end to end |
| Weeks 7–12 | Migration rehearsals and roofing workflow gaps | Critical workflows accepted; all source IDs accounted for; no unexplained money differences |
| Weeks 13–16 | Integrated controls, UAT, recovery and deployment rehearsal | Release blockers cleared and operational runbooks exercised |
| Weeks 17–24, as required | Limited parallel operation and correction of observed issues | Owner/controller accept pilot scope and evidence; production gates explicitly recorded |

The package estimates, integration/rehearsal work, pilot observation and dependencies must be reconciled during the first two weeks; the time windows are not independent staffing allocations. At 60 delivery hours/week, 16–24 weeks provides **960–1,440 delivery hours**. Compare the remaining sized backlog against that envelope; shrink scope or extend the date if it does not fit. Do not compress by skipping acceptance/recovery.

For the much larger master scope, use a provisional **rough-order planning envelope of 16–28+ months** for two developers, not a contracted date: pilot 16–24 weeks, broader single-company depth another 16–24 weeks, then remaining enterprise/provider/SaaS depth roughly another 36–72 weeks. Those assumptions are highly uncertain until sized; some phases can overlap but provider, operational and accounting gates cannot be wished away. Re-forecast after each release rather than selling this range as proven velocity.

### Forecast formula

Use both measures once the first two weeks produce evidence:

`effort floor in weeks = remaining delivery hours / observed sustainable delivery hours per week`

`throughput range in weeks = remaining similarly sized packages / low-to-high observed weekly acceptance rate`

Then account for the dependency critical path and explicit external wait/observation windows. Do not add the same wait twice if it is already included in observed cycle time. Use the more conservative supported forecast. With fewer than roughly 20 completed packages, show individual observations/ranges; do not present a statistically credible P85 completion date from a tiny sample.

## Weekly operation

Monday: 30-minute scope/capacity check; commit two bounded packages with acceptance tests and owners. Daily: 10-minute blocker/review check. Midweek: integrate the current slice and verify actual behavior. Friday: 45-minute demonstration, acceptance and scorecard update. Each person reviews the other's work; financial acceptance also requires the actual controller when company policies/books are involved.

Escalate external access blocked for more than two business days, review waits over one day, two weeks below planned throughput, any critical defect, or any unexplained financial difference. Preserve blocked work in the timeline instead of hiding it by repeatedly restarting a ticket. Add scope changes to the backlog and re-forecast; never silently expand a commitment.

## Immediate next five working days

1. Confirm each person's technical role and available hours; select the bounded pilot job set.
2. Inventory JobNimbus account objects and available API/report/attachment access using the administrator account. Create a dedicated restricted integration key if choosing API access, or make supported exports manually; do not share the account password.
3. Select a representative sample covering active/completed jobs, partial invoices, credits, payments, attachments, custom fields, inactive users and duplicates where present.
4. Build and review the source-to-RoofUs mapping and reconciliation controls in the companion JobNimbus plan.
5. Accept the first two bounded packages and record measured cycle/effort, then revise the forecast.

Companion: [JobNimbus extraction and DuckDB plan](JOBNIMBUS-EXTRACTION-AND-DUCKDB-PLAN.md). Weekly template: [scorecard](TWO-PERSON-WEEKLY-SCORECARD.md).
