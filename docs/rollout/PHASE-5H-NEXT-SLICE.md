# Phase 5H — customer balance reconciliation and statement preparation

Proposed next local development slice, pending sponsor instruction. Keep QuickBooks authoritative and preserve all billing, AR, preparation claims and cash posting history.

Combine exact active customer AR sources with synthetic cash/credit application movements into a reproducible customer activity and invoice allocation view. Keep aggregate AR, invoice allocations, unapplied receipts and unapplied credits distinct. Count existing credits once; their allocation must not reduce customer AR a second time. Tie per-customer and per-source movement back to both retained immutable ledgers and surface source corrections, reversals, pending replacements and invalid dependencies explicitly.

Add independently reviewed reconciliation and private statement preparation with an explicit cutoff and frozen source/hash basis. Opening balances must remain unknown unless a separately defined accepted opening-balance contract establishes them; do not invent openings, imply external bank reconciliation or label synthetic movement a production balance. Private statement export should disclose the synthetic purpose, cutoff, unknown openings, unreconciled status, disputed/pending activity and QuickBooks authority. Actual customer delivery requires a later separately authorized contract.

Verify exact cents, cutoff behavior, source identity across corrections, credit/receipt double-count prevention, current permissions/private evidence, concurrent review, coherent restore/replay, mobile workflows and unchanged preview records. No bank call, collection, live statement sending, production posting, QuickBooks write, opening migration or book cutover is included in this proposal.
