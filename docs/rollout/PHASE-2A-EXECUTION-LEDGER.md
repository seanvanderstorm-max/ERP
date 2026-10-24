# Phase 2A execution ledger

October 17, 2026. User authorized proceeding with the CRM foundation described in the P2A next-slice scope. Use the existing code-work, inline execution, test-first and independent review workflow.

## Contract and plan

1. Create a separate marker-verified local test/restore database pair; preserve the existing preview database and admin/admin login.
2. Demonstrate missing CRM behavior. Add scoped lead, stage, receipt, and immutable activity tables with canonical customer/property/branch relationships.
3. Deliver lead capture, assignment, source, qualification, stage/loss review, duplicate review, next-action/date and append-only activity commands; current grants/branch checks, revisions, safe retries and transactional history.
4. Integrate Leads into the protected UI with search/stage/follow-up filters, forms, safe retries, explicit conflicts and activity history. No fake contacts or outbound communication.
5. Extend coherent recovery and prove scoped denials, concurrency, duplicate review, rollback, retries, activity preservation and browser persistence.
6. Review, verify, migrate the preserved synthetic preview additively, update evidence and next-slice gates.

## Rulings

- Use canonical customers/properties; require their relationship and active assigned branch. Owner is an active identity membership with access to that branch and leads:read. No free-text employee impersonation.
- Initial stages: New, Contacted, Qualified, Won and Lost. Labels/order/enabled state are configurable with a separate leads:configure grant. Semantic stage codes remain stable; Won here is a CRM disposition only, not a signed contract or automatic job conversion.
- Qualified/Won require an explicit qualification note; Lost requires a reason. Reopening requires explicit reviewed changes. Closed leads cannot retain an outstanding next action.
- Duplicate detection concerns visible open leads for the same customer/property/branch. Return review candidates, require explicit acknowledgment of a currently visible candidate, and append that decision to history. No silent merge; no names/counts from unauthorized branches/entities.
- Date-only follow-up due dates stay date strings; no invented tax, calendar timezone or automated reminder rule. Notes and follow-ups are saved internally and send nothing externally.
- All lead changes and activities are revisioned and idempotent, with an immutable before/after activity snapshot in the same transaction. No conversion into jobs or transfer of private documents in this slice.
- A new isolated test/restore database pair protects current preview records from fixture resets. Preview schema updates are additive migrations only.

## Evidence

Completed synthetic development evidence is recorded below and in [the verification report](phase2a-verification.json).

## Completed evidence — October 17, 2026

- Separate marker-verified test/restore pair prepared; required test.env and a pre-connection preview refusal protect existing preview data. Regression check covers valid preview markers and inherited override settings.
- Missing CRM endpoint first demonstrated by failing HTTP test (404 instead of authenticated 401); workflow, concurrency, state, history rollback and scoped-denial checks then implemented and passed.
- Migration 004 adds four forced-RLS tables, composite relationships, immutable runtime activity/receipts and indexes. Readiness verifies 17 scoped tables.
- Capture/ownership/source, stage settings, qualification/loss/reopening, next-action/date, explicit duplicate review and revisioned notes/history delivered through the protected UI.
- Final root suite: 26 passed, 0 failed. API suite: 23 passed, 0 failed. React production build passed (1597 modules). Real Chrome CRM acceptance: 14 passed, no page errors. Desktop/history/mobile screenshots inspected.
- Coherent source snapshot and isolated dump/restore compare CRM stages/leads/history/receipts alongside canonical records and private document bytes; restored CRM receipt replay preserves history. See phase2a-restore-verification.json.
- Independent requesting-code-review reviewer found P1 optional-test-config fallback. Required configuration plus preview database refusal fixed it; reviewer confirmed resolution and no further material findings.
- Preview restarted through additive migration only. Before/after SHA-256 of existing canonical records, document bytes/versions, audit and receipts matches exactly. Updated admin/admin login, Leads availability, readiness and logout verified without inserting preview business fixtures.
- P2A complete in synthetic development; P2B inspection scope prepared. Full Phase 1 and Phase 2 remain unreleased with existing real-data/pilot gates retained.
