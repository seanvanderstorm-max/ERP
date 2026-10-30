# ROOF ERP — start here

October 16, 2026 · US-first, with Sage 50 retained as a major accounting-depth benchmark.

Open [the complete reader](ROOF-ERP-MASTER-BLUEPRINT.html) for the master specification, execution prompts, and research assessment together. It includes navigation, responsive formatting, and a print layout.

For an AI implementation session, provide:

1. [Master build prompt and specification](ROOF-ERP-MASTER-BUILD-PROMPT-V2.md).
2. [Research, current-state evidence, and gaps](ROOF-ERP-RESEARCH-AND-SOURCE-ASSESSMENT.md).
3. [Common execution contract and one phase prompt](ROOF-ERP-PHASE-EXECUTION-PROMPTS.md).
4. [Requirement register](ROOF-ERP-REQUIREMENTS.csv) and relevant repository access.

Use [acceptance scenarios](ROOF-ERP-ACCEPTANCE-SCENARIOS.csv) to plan checks. Use the [Sage source checklist](ROOF-ERP-SAGE-SOURCE-COVERAGE.csv) for subsequent module-level accounting investigation. Its rows deliberately remain pending review; catalog coverage is not verified software parity.

The documents are detailed planning deliverables. No product code, accounting books, provider connections, or deployed site was changed by this work. The earlier master prompt and project documents remain intact.

Rebuild generated registers with `python reports/build-roof-erp-registers.py`. Build the HTML reader with `node reports/build-roof-erp-reader.mjs <absolute-bundled-node_modules-path>`. The reader uses the existing bundled `marked` package; no installation is required. [Delivery verification](ROOF-ERP-DELIVERY-VERIFICATION.json) records document word counts, hashes, requirement/scenario counts, and local-link checks.
