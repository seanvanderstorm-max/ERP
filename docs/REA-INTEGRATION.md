# REA integration

Verified 2026-10-15 against the official [REA website](https://rea.tools), [source repository](https://github.com/morluto/rea), [CLI documentation](https://github.com/morluto/rea/blob/main/docs/cli.md), and the published `rea-agents@6.4.0` package. Node v24.21.0 satisfies that package's declared runtime requirements. The official static-analysis CLI was actually executed against this project's owned `src` directory and produced `tools/rea/evidence.raw.json`.

## Implemented interface

REA is a local developer investigation tool. Roof invokes its real `analyze-javascript-application` command, saves the unmodified evidence record locally, validates the record, checks analyzed module hashes against current source, and publishes a small provenance summary at `/rea-evidence.json`. The UI can display its status, source digests, exported module relationships, coverage and limitations.

Run from the repository root in PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/rea/analyze.ps1
```

The execution-policy override applies only to that PowerShell process; it does not change the system policy. To inspect a final compiled directory, use `-Target dist` after building. The script restricts targets to this project. It uses the official npm package pinned to 6.4.0; npm may download that package into its cache. It does not install a global command, change the user's Codex configuration, install a native decompiler, or start a network service. The raw evidence remains local because it can contain source and absolute paths. Only the bounded summary is intended for the public demo.

The summarizer consumes verified observed fields: `operation`, `evidence_id`, `subject.digest.sha256`, `normalized_result.statistics`, `normalized_result.graph.coverage`, and source-module observations. It refuses a mismatched target/invalid envelope and marks changed source as stale. The recorded generated time is the evidence file's modification time. It does not convert a successful parse into a claim of tested accounting correctness.

## Optional coding-agent MCP configuration

`tools/rea/mcp.config.example.json` illustrates REA's documented stdio command. It is an example file, not an installed connection. REA's supported setup flow is `npx rea-agents@6.4.0 setup --client codex`; setup previews changes and the client must restart after registration. This delivery uses direct CLI execution, so no restart is needed. [Official setup instructions](https://rea.tools/get-started/).

## Investigation boundaries

Use owned local source, synthetic data, public open-source targets with pinned revisions, or expressly authorized demo installations. Record target digest, tool version, source/repository/license and observed limitations. A developer can trace source export → command → validator → journal builder → report and compare deterministic test outputs; source/AST observations and runtime observations must remain distinct.

For production integrations, REA output is supporting implementation evidence. It is not a bank feed, insurance data service, accounting vendor connection, or financial posting API. The deployed static site cannot execute local REA and has no remote shell/debug bridge. Future private investigation workers would need isolation, authorization, bounded inputs, malware controls and private artifact retention before handling nonpublic software.

## Validation evidence

The first executed source analysis reported one parsed file, 5,314 AST nodes and zero parse failures, with complete graph coverage for that bounded artifact. Its exported source module was `lib/ledger.mjs`. Subsequent reruns may replace these values as the app grows; `public/rea-evidence.json` is the authoritative record for the latest captured run. The full record explicitly states that static relationships do not prove execution. Browser/UI and ledger tests are separate evidence.
