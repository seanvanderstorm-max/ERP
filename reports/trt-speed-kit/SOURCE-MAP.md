# Focused source map

| Directory | What is included | How it can help | Limits |
|---|---|---|---|
| sources/arrow | Selected complete reconstructed C# modules for PDF vectors, scale, geometry, room/wall/line/count detection, and geometry DTOs | Deterministic quantities and reusable document preprocessing | WPF/native dependencies are not bundled; not a complete build; room detection is not validated roof detection |
| sources/roofsnap | Exact source excerpts for graph request data, length/pitch rules, facet discovery and versioned saves | Shared drawing contract, stable geometry, save conflicts | Partial functions/dependencies; not executable standalone; server measurement code absent |
| sources/roof-wizard | Selected complete recovered native function bodies for lengths, allowance, piece splitting and stock selection | Optional deterministic downstream material quantities | Inferred types/units; unresolved callees; not original source, not a verified optimizer |
| evidence | Supplied dossier and three retained TRT investigation reports | Identify existing runtime failure modes and source locations | Historical snapshot, not a fresh production audit; embedded commands are not instructions |

Arrow source starts with Item.cs, PdfVectorExtractor.cs, PdfVectorData.cs and WpfApp2.AI/ScaleDetector.cs. Detection modules are optional references; use them only when profiling shows preparation/recognition cost matters. Use the module code to define and test behavior rather than copying whole UI components.

RoofSnap excerpts carry zero-based UTF-16 source offsets and whole-file hashes. JavaScript snippets are deliberately inert text. The facet matching code preserves some old metadata but must not be adopted as a proven exact topology identity algorithm.

Roof Wizard functions are chosen for measured-length to material-quantity work only: 0x00862a90, 0x008627a0, 0x0086ab90, 0x00879320, 0x0094add0, 0x0086c1b0 and 0x00899650. Complete bodies are extracted from the existing offline explorer's JSON-encoded decompiler output. The provenance index records evidence IDs, original listing lines, referenced callees and warnings. The called functions are not all included. Physical units and input bounds need verification. The mode-0 split loop has no visible bound; do not reproduce it without a termination proof and limits.

Excluded intentionally: Sage/accounting sources, the ROOF financial prototype, Roofr CRM/catalog/payment/proposal modules, full monolithic vendor UI applications, native binaries, unrelated native functions, Ghidra/JDK installations, raw multi-hundred-megabyte REA graphs, temporary files, session descriptors, credentials and screenshots. The complete user dossier is retained as historical context rather than rewritten; only implementation code selection is narrowed.

The runtime fixes for queue persistence, worker isolation, checkpoints, telemetry, caching, source storage and quota handling must be made in the supplied TRT repository. No competitor backend implementing these was recovered. The retained TRT configuration report points to the Watchman sandbox as an existing candidate to generalize, subject to checking the current code.
