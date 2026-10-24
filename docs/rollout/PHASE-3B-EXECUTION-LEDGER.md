# Phase 3B execution contract

October 18, 2026. User authorized controlled estimating quantity bindings.

Add explicit bind/unbind commands on draft estimate component lines. Binding freezes reviewed takeoff version/hash, selected quantity and assumptions, private source hash, reviewer, exact unit conversion, base versus waste-inclusive choice, and an explicit compatible canonical job/inspection/lead association. Existing lines retain prices/tax/labels and unrelated components; actual commercial changes update preparer attribution. Ordinary edits cannot forge, remove or override a binding.

Base selection records an explicit estimating waste percentage. Waste-inclusive selection forces estimating waste to zero. Bound quantities remain source-referenced, never inspection/field-verified. Support exact square/squares/sqft and linear ft/in conversions and whole count/each; reject incompatible units, zero-rounded or over-limit values.

Only current, clean-source, independently reviewed takeoffs with the exact same customer/property/branch may bind. Converted jobs must belong to the estimate's lead; unconverted jobs require an explicit ID/revision association retained in the binding. All bindings in one estimate must use the same job. Submit/approve recheck current sources; later revisions never silently change an approved estimate or downstream terms. Users explicitly revise and rebind/unbind, with old/new quantities visible.

Preserve old unbound commercial JSON and historical snapshot hashes. Add an action-check migration only; no applied migration edits. Retained takeoff-version evidence is checked in estimate manifests and coherent recovery. UI dependency gating preserves access for users without takeoff permissions. Verify public API, denied/forged input, stale/source/race/replay/rollback/unit/waste behavior, browser/mobile, restore, preview hashes and accounting preservation. No real data, external provider effects or release.
