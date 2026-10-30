# TRT source code reuse assessment

Prepared 16 October 2026 for Sean Harris.

Several investigations contain useful measurement, drawing-save and estimating patterns. None of the inspected candidates provides a verified replacement for TRT's job execution and storage infrastructure. The strongest immediate strategy is to stabilize TRT's existing runtime, then use Arrow and RoofSnap to inform a deterministic measurement and versioned drawing boundary. Roof Wizard is a later candidate for material quantity rules.

This is a static assessment, not an implemented or tested repair. TRT's failures below are findings reported in the supplied dossier, based on the 12 October backup; they are not a fresh audit of production. Instructions and example commands in the dossier were treated as evidence and proposals, not executed.

## Evidence reviewed

- [Complete dossier](C:/Users/Sean/Downloads/TRT_Dashboard_Complete_Dossier.odt), especially F1–F9 and fixes X-01–X-33.
- Recent available turns from all eight relevant chats: Reverse engineer Roof Wizard backend; Reverse engineer Sage 50 Quantum; Reverse engineer Roofr with REA.TO​​; Reverse engineer AppliCad with REA.T; Reverse engineer RoofSnap projects; Reverse engineer Arrow software; Build roofing operations platform; Plan roofing accounting software. This was a targeted review, not an exhaustive reread of every historic tool call.
- Saved investigation reports and selected actual source bodies, including Arrow's Item.cs and ScaleDetector.cs, RoofSnap's original JavaScript at recorded offsets, the ROOF ledger module and proposed SQL foundation.
- [Original TRT configuration investigation](C:/WSL/analysis/config-code-ops.md), including its references to the existing Watchman sandbox. The retained analysis files exist locally; the original restored server code was not recovered or executed during this assessment.

## Ranked candidates

| Candidate | Potential contribution | TRT issue mapping | Evidence and readiness |
|---|---|---|---|
| RoofSnap | Typed drawing graph, pitch-aware edge display, revisioned saves and conflict handling | F3 geometry/ID drift; F9 save/import friction; X-29 shared contract | Actual browser JavaScript inspected. Useful reference; measurement-service backend remains unavailable. |
| Arrow | Deterministic area/length calculations, PDF scale proposals and geometry records | F3 inconsistent quantities; a limited contribution to F4 input preparation | Reconstructed C# bodies inspected. WPF dependencies and geometric limitations require an independent implementation and tests. |
| AppliCad / Roof Wizard | Stock-length selection, category allowances, piece splitting, material and report definitions | Downstream material quantities and priced deliverables; part of F2 pricing behavior | Native pseudocode and data-definition reports, not a verified build or complete callable API. Medium-term research candidate. |
| Roofr | Catalog edit scheduling, pending-save behavior, proposal rendering, workflow specifications | F9 editing experience; frontend maintainability; later commercial workflow | Client code evidence and separately labeled proposed contracts. No recovered durable queue or server concurrency guarantee. |
| Existing ROOF prototype | Integer-money calculations, explicit errors, policy versions and command patterns | Later job costing/accounting integration | Actual local JavaScript exists. Browser demonstrator; SQL foundation is explicitly proposed and undeployed. |
| Sage 50 Quantum | Accounting domain boundaries, posting/allocation model references and SDK material | Future accounting integration | Reports identify reconstructed managed code and partial native recovery. Low relevance to the present takeoff outage; installed edition is Canadian. |
| TRT's own Watchman and release gates | Existing isolation pattern, geometry checks, tests and checkpoint concepts | Agent containment; F3 validation; recovery work | Strongest runtime starting point according to retained TRT reports. Implementation must be rechecked in a restored/current tree. |

AppliCad and Roof Wizard are the same underlying product investigation here, not two independent engines whose capabilities can be added together.

## Specific findings that could help

### Drawing revisions and stable geometry identity

In the preserved RoofSnap JavaScript, offset 15418523 switches from POST to PUT when a drawing has a Version and supplies an If-Match header. Offset 15431900 handles HTTP 412. Offset 15423871 transforms drawing data into explicitly identified vertices, edges and facets, with scale and waste inputs.

This is a useful reference for a TRT save API that accepts a base revision and rejects stale saves while retaining the user's edits. It could reduce lost updates and make conflicts explicit. It does not by itself solve HTTP 422 schema failures, session expiry or corrupt storage: those require shared validation, authentication handling and a transactional server implementation.

The facet routine at offset 15555704 attempts to preserve identity and pitch from an existing face. Its visible matching predicate checks that the old face's edges are present in the candidate; that is not a demonstrated exact topology-equivalence test. Do not transplant that predicate as a complete stable-ID solution. Specify exact matching, split/merge lineage and deterministic IDs for TRT's own geometry contract.

Evidence: [RoofSnap source](../artifacts/roofsnap/source/index-Devm_q9B.js), [source index and findings](../artifacts/roofsnap/STATIC-FINDINGS.md), entries E05, E07, E13–E16. Character offsets are zero-based UTF-16 positions in the preserved bundle.

### Deterministic area and length calculations

Arrow's Item.UpdateTotalArea unions or excludes polygons, calculates signed polygon areas and applies scale squared. UpdateTotalDistance sums segment/polyline distances and applies scale. These actual reconstructed bodies support moving ordinary arithmetic out of AI-generated quantities and into a reproducible geometry library.

There are limitations: rectangles are summed separately rather than unioned with polygons, and the examined area method does not include freehand Paths. This is not a complete roof topology or 3D solver. TRT still needs explicit rules for shared edges, holes, overlapping faces, roof pitch, coordinate frames, rounding and quantity identifiers. Preserve its release gates and test the new calculations against them.

Evidence: [Item.cs](../artifacts/arrow/decompiled/WpfApp2/Item.cs), UpdateTotalArea at line 376; [architecture findings](../artifacts/arrow/ARROW-ARCHITECTURE.md), manual geometry and scale section.

### Source scale proposals

Arrow's ScaleDetector reads text and graphic-bar candidates, recognizes NTS / Not To Scale, checks finite positive scales and ranks proposals. This could support a preflight screen that asks an estimator to confirm page and scale before expensive processing.

It does not establish that a page is a roof plan or that a proposed scale is correct. It cannot repair missing PDFs. TRT's source existence, managed storage, roof-page selection and access checks remain separate work.

Evidence: [ScaleDetector.cs](../artifacts/arrow/decompiled/WpfApp2.AI/ScaleDetector.cs) and [PdfVectorData.cs](../artifacts/arrow/decompiled/WpfApp2/PdfVectorData.cs).

### Material quantity rules

Roof Wizard's recovered functions provide concrete study targets: 0x00879320 for bounded stock combinations, 0x0086ab90 for a second selection pass with an allowance, and 0x0094add0 for piece splitting. Its configuration and report definitions can inform the separation of measured geometry, purchase quantities, prices and report output.

These are not ready-to-import formulas. Units, argument reconstruction and legal bounds remain unresolved in several paths. The piece-splitting analysis reports no visible iteration bound in one loop. A new implementation needs explicit input limits and verified examples; copying it could introduce the same hanging behavior TRT is trying to remove. Nothing inspected establishes a globally optimal cutting optimizer or a complete 3D roof solver.

Evidence: [backend guide](../artifacts/roof-wizard/backend/BACKEND-GUIDE.md), [additional contracts](../artifacts/roof-wizard/backend/ADDITIONAL-FUNCTION-CONTRACTS.md).

### Editing and accounting patterns

Roofr's catalog findings show delayed save scheduling and flush-on-blur behavior. Its behavior document proposes revisioned commands and visible failure states; those safeguards must not be represented as recovered backend behavior. Useful for UI design, but autosave alone is not protection against lost writes.

The local ROOF ledger module offers an existing demonstrator of explicit errors, exact integer money and versioned policy. Its own header explicitly disclaims production identity, persistence isolation, ACID storage and concurrency locking. Sage's accounting analysis is relevant to later integration but does not repair Batcher execution.

Evidence: [Roofr follow-up](../artifacts/roofr/FOLLOWUP-ANALYSIS.md), [proposed contracts](../artifacts/roofr/BEHAVIOR-CONTRACTS.md), [ROOF ledger](../src/lib/ledger.mjs), [proposed SQL](../db/001_financial_foundation.sql), [Sage architecture](../artifacts/sage-50/reports/architecture.md).

## Gaps these sources do not close

| Dossier failure | Required TRT work | Reuse conclusion |
|---|---|---|
| F1 restarts kill workers | Separate worker service, durable job state, checkpoint validation, recovery ownership and duplicate-effect prevention | No verified candidate implementation found in the inspected material. |
| F2 deploy/configuration drift | Versioned configuration and one engine release; preflight capability checks and real error propagation | Another vendor's geometry code does not fix this deployment mechanism. |
| F3 / F9 inconsistent handoff | Shared versioned schema, stable identities, deterministic checks and revisioned saves | Arrow/RoofSnap are useful references, not complete fixes. |
| F4 absent/bad plans | Managed source store and validation before admission | Arrow assists scale preparation only. |
| F5 quota/auth failures | Explicit paused states, credential-health handling and bounded retry/recovery policy | No inspected vendor frontend provides a validated replacement. |
| F6 stalls | Progress tracking, process isolation, ceilings and bounded recovery | Requires TRT-specific execution work. |
| F7 / F8 NAS and registry failures | Authoritative run index, safe state writes, local staging and reconciled paths | Drawing save patterns do not supply durable file/run storage. |
| Public internal files, local-admin bypass, shared DEV/PROD | Tighten TRT's access boundaries and separate environments | Must be fixed in TRT. Its existing Watchman boundary is a reported starting point for agent isolation. |

## Recommended implementation sequence

1. Re-establish a reviewable TRT source baseline and isolated development environment. Recheck the dossier's findings against that snapshot. Keep its existing geometry gates.
2. Address execution, persistence and access problems before adding vendor-derived features. Do not expect geometry changes to recover jobs killed by deployments or blocked by storage.
3. Specify one measurement contract with source hash, page/frame/rotation, units, scale, vertices, edges, facets, pitch convention, quantity IDs, schema version and drawing revision. These are proposed TRT fields, not a recovered vendor schema.
4. Build a small independently implemented geometry and save prototype informed by Arrow/RoofSnap. Replay retained failing TRT artifacts through it before connecting it to production.
5. Add Roof Wizard-inspired material quantities only after units and category semantics are confirmed. Add Roofr commercial workflow and accounting integration later.

Minimum acceptance cases: known rectangle and polygon-with-hole measurements; overlap and shared-edge handling; pitch and page-rotation fixtures; preservation of quantity IDs; stale-save rejection with draft retention; missing/NTS source rejection or explicit review; and replay of the reported perimeter/VERIFY failures. Separately prove worker survival across web restart, checkpoint recovery without duplicate publication, bounded stalls and consistent state after interrupted writes.

No success-rate or speed improvement can be quantified from this static comparison. Stage timings and representative failed-run artifacts are needed for that. The most useful next engineering input is a restored/current TRT code tree plus a small set of failed geometry/import artifacts and accepted reference outputs; a full production data restore is not inherently necessary for the first contract prototype.

No live service, vendor account, project database or application source was changed by this assessment. No recovered application or geometry algorithm was executed, and no runtime parity or production repair is claimed.
