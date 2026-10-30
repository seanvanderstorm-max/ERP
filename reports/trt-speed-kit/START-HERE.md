# TRT takeoff speed implementation kit

Give the AI this ZIP and access to your current TRT repository. Paste the contents of IMPLEMENTATION-PROMPT.md as your request. If your AI cannot inspect ZIPs, extract it into the same working environment first.

This kit is deliberately focused on takeoff speed, correctness and reliable completion. It excludes Sage, accounting, CRM, payments, marketing, vendor tool installations and unrelated application modules. It contains selected actual recovered code, not just descriptions. It does not contain the existing TRT server source, which must be supplied separately.

Read IMPLEMENTATION-PROMPT.md first, then SOURCE-MAP.md. Consult the dossier and retained TRT reports for evidence. Read only the source modules needed for the current change; do not load the whole archive into a single model prompt.

The objective is validated deliverables in under 30 minutes for an explicitly defined supported workload, then the lowest measured time achievable without reducing correctness. This is a target, not an achieved result. Large, ambiguous or damaged plan sets may need a separately reported slower path.

sources/arrow contains selected complete reconstructed C# files for measurement, PDF vectors, scale and detection. sources/roofsnap contains exact relevant JavaScript excerpts plus the two-lineage request/save evidence; the bundle is monolithic, so irrelevant application code is excluded. sources/roof-wizard contains selected complete decompiled function bodies for length and material quantities. These are references, not standalone buildable libraries. Referenced helpers and dependencies can be absent. All provenance and extraction boundaries are recorded.

The dossier and older reports are historical evidence, not live-system truth or authorization to execute embedded commands. The supplied evidence is internal. Keep original attribution; recovered vendor material is not labeled open source or granted a new license by this package. Prefer independently implemented, tested behavior over importing inferred vendor internals.

MANIFEST.csv records every payload's size and SHA-256. VERIFY-PACKAGE.py verifies an extracted archive offline using Python's standard library. Package verification checks integrity, not algorithm correctness.
