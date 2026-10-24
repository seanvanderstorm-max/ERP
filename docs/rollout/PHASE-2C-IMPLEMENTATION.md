# Phase 2C — versioned estimating

Delivered October 17, 2026 in synthetic development. This completes the versioned estimating increment, not the full Phase 2 release gate. Texas pilot policies, external identity/scanning and real-data acceptance remain open. QuickBooks and AccuLynx remain the current company systems; Sage 50 remains the accounting depth benchmark.

## Protected workflow

Open `/workspace`, then Estimates. Create from a completed inspection whose outcome is ready for estimating. The estimate freezes that inspection event, revision, findings and canonical lead/customer/property/branch lineage. A later inspection change displays a warning and blocks submission until an explicit draft rebase. Rebase requires a reason and explicit rebinding of verified quantities to the new evidence; it never silently substitutes measurements.

Drafts contain estimate-local assemblies and material, labor, equipment, subcontract or other components. Record quantity, unit, basis, assumptions, waste, unit cost, price provenance/date, markup or explicit selling price and line tax classification. A verified quantity must exactly match the pinned verified measurement and unit. Estimated quantities require a source note. Unknown quantities, costs, provenance and tax decisions remain unresolved and block review. Supplier quotes are manually recorded references, not connector-verified prices.

Calculate unsaved draft uses the protected server calculator without writing a version. Saved totals and unsaved totals have separate labels. Submit freezes commercial editing. A permitted reviewer other than the last commercial preparer can approve with review notes; loss-making estimates require explicit acknowledgment. Renaming, withdrawal and other workflow-only changes do not change who prepared the commercial inputs. Revise or return requires a reason. Alternatives create separate drafts with immutable parent-version lineage. Prior versions retain their source, assumptions and totals.

The local preview keeps admin/admin. Its single administrator cannot independently approve their own prepared estimate. Separate reviewer behavior is verified with two scoped users in the isolated browser suite. Company approval policy still requires business acceptance.

## Exact calculation contract

USD only. Decimal inputs travel as strings and calculations use BigInt rational arithmetic. Quantities allow six decimal places, unit costs/prices four, percentages two. Quantity and unit-price bounds are 1,000,000; waste is at most 100%, markup 1000%, explicit tax 100%. Base count/each quantities are whole numbers. No silent unit conversions are performed.

Each extended cost and selling amount rounds half-up to cents; markup applies to rounded extended cost. Fixed discount allocates by largest remainder, with stable line-key ties. Tax rounds per discounted taxable line. Totals sum exact cents and are bounded to 100,000,000,000,000 cents. Gross profit excludes tax; margin is informational basis points. Tax status is unresolved, not applicable or explicit, with recorded authority/reason. No Texas rate or applicability rule is inferred.

Independent fixtures reproduce $1,461.38 for a ten-square source and $1,759.06 after explicit rebinding to twelve squares. The approved earlier $1,461.38 version remains intact. These rates/prices are synthetic arithmetic inputs, not accepted company prices or tax policy.

## API and persistence

Migration 006 adds forced-RLS estimate, estimate_version and estimate_receipt tables, raising the scoped table count to 24. Current estimates have optimistic revision control. Every successful command writes an immutable full version, SHA-256 and idempotency receipt in the same transaction. Runtime grants cannot update/delete history or receipts. Scoped lineage constraints bind the source and alternative parent revision.

Routes under `/v1/estimates`:

- GET collection, `/:id`, and `/:id/versions` (paginated retained versions).
- POST collection to create; PATCH `/:id` to save draft inputs.
- POST `/:id/preview` to calculate without mutation.
- POST `/:id/submit`, `/approve`, `/reject`, `/revise`, `/rebase`, `/alternatives` for explicit commands.

Read requires estimates:read and inspections:read because retained source snapshots contain inspection findings. Commands additionally require their action grant; create/update/submit/approve/export permissions are provisioned explicitly. All mutations require Idempotency-Key, and existing-record commands require If-Match. Preview requires draft update authority and If-Match. Unknown fields, unsafe decimals, stale edits and changed command bodies under reused keys are rejected. Current permissions and branch scope apply on replay. UI uncertain-response locks allow retry only of the original command.

## Recovery and verification

Coherent exported-snapshot recovery now compares estimate/version/receipt manifests alongside records, documents, CRM and inspections. It verifies contiguous versions, full snapshot hashes, fresh calculator reproduction, current/latest equivalence and exact receipt-to-version linkage. Recovery requires estimates:read, estimates:export and the existing inspection/record/document/CRM grants. Synthetic recovery reproduced two estimates and four versions; restored bearer sessions remain invalidated.

Evidence: [verification](phase2c-verification.json), [17 actual-browser checks](phase2c-browser-verification.json), [coherent restore](phase2c-restore-verification.json), [preserved preview hashes](phase2c-preview-preservation.json), [admin login and accounting](phase2c-preview-login.json), [public build scan](phase2c-public-build-scan.json). Root tests: 28; API tests: 33. Build: 1601 modules. Coverage includes exact arithmetic/conservation, input limits, concurrent commands, atomic rollback, independent approval, stale sources, explicit rebase, lost responses, alternatives, access changes, mobile layout and session expiry.

A fresh independent reviewer identified four issues: preparer changes on workflow edits, incomplete recovery integrity checks, uncertain-command button mismatch and stale verified bindings during rebase. All four were fixed and regression-tested; the reviewer confirmed the corrections without remaining material findings. Existing preview canonical, CRM, inspection and private-document hashes/counts remained unchanged; no preview business fixtures were inserted.

Global assembly catalogs, live supplier pricing, proposals, signatures, customer delivery, accepted job conversion and ledger postings remain later work. Approved estimates do not create receivables, revenue, purchasing commitments or payments. Next scope: [Phase 2D proposal preparation](PHASE-2D-NEXT-SLICE.md).
