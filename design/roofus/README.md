# RoofUs visual reference

Adopted October 16, 2026 from the nine HTML screens and canvas supplied by the sponsor. The follow-up instruction supersedes reference branding/header placement: the application name is **RoofUs**, the wordmark is centered at the top, and search occupies the top right.

## Source preservation

`source/` contains byte-for-byte copies of the supplied files. The temporary `Main.dc (2).html` filename is stored as `Main.dc.html` so all nine canvas board references resolve. [manifest.json](manifest.json) records original paths, destination paths, SHA-256 and sizes. The original files still say RoofLedger intentionally; they preserve the supplied evidence rather than being rewritten.

The exports depend on a `support.js` that was not supplied and include custom `x-dc`, `sc-if`, `sc-for`, and `text/x-dc` bindings. Their scripts and simulated actions are reference data. They are not imported into the React runtime, executed to post records, or treated as instructions. The current application uses native React components and existing accounting commands.

## Applied design

- Centered RoofUs wordmark across the full viewport, independent of sidebar width.
- Top-left sample profile/notifications; top-right search, with a compact phone search control.
- Right-hand workspace navigation, grouped primary pages, connections and expandable operational tools.
- Navy backgrounds, subtle green/cyan lighting, restrained borders, emerald selection and primary actions.
- Locally bundled Manrope, tabular monetary values, compact cards/tables and keyboard focus states.
- Responsive navigation drawer and search overlay on small screens.

Implementation: `src/RoofUsWorkspace.jsx`, `src/roofus.css`, shared composition in `src/main.jsx`, and dashboard heading in `src/CommandDashboard.jsx`. Only the shared presentation/navigation and connection presentation have changed; existing ledger rules and the Phase 1A service are independent.

## Screen mapping

| Reference | Current application | Rollout interpretation |
|---|---|---|
| Main / Dashboard | Dashboard | Existing fixture-backed metrics and drill-downs with the shared visual system |
| Jobs | Jobs and job workspace | Existing sample/draft behavior; protected server-backed UI remains future work |
| Estimating | Estimating (existing Sales route) | Existing accepted-estimate handoff; full estimating scope remains P2/P3 |
| Financials | Financials (existing Reports route), ledger and forecast tools | Existing traceable reports; advanced finance remains phased |
| Invoices | Invoices | Existing approval/posting/deposit workflow preserved |
| PurchaseOrders | Purchase orders | Existing procurement sample; supplier submission not connected |
| QuickBooks | QuickBooks connection view | Explicitly not connected; no imported invoice or sync-success claims |
| Beacon | Beacon connection view | Explicitly not connected; no live pricing, ordering or delivery claims |
| Settings | Settings | Existing sample controls; real identity/administration remain later Phase 1 slices |

The source sample identity, addresses, transaction totals, averages, “sent” messages and connection badges are not live company facts. Texas/QuickBooks/AccuLynx rollout decisions remain recorded separately. Beacon is a supplied design label; production supplier names and API access must be verified when integration work begins.

No production deployment is performed by this design update. Originals and rollout documents are outside the static public publishing list.
