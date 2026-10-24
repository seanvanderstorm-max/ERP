# Roof backend reconstruction

A runnable local computational backend derived from selected Roof Wizard static-code observations. **This is an initial implementation, not the entire Roof Wizard backend, original source, or a runtime-equivalent replacement.** The companion investigation contains the much larger recovered function corpus and feature catalog.

No dependencies are required beyond Node.js 22 or newer; tested with Node 24.21.0. Run from this directory:

```powershell
npm test
npm run example
npm run example:job
npm start
```

The HTTP server binds only to `127.0.0.1:8786`. Set `ROOF_BACKEND_PORT` to choose a different port. It is a local development service with no hosted deployment, database, login or project persistence. It does not load or execute the vendor binaries. No change was made to the existing public demonstration.

```powershell
Invoke-RestMethod http://127.0.0.1:8786/v1/calculate/split-pieces -Method Post -ContentType application/json -Body '{"mode":0,"stockLength":6000,"allowance":150,"runLength":12000}'
```

The result is three pieces of length 4,100. Three pieces require two 150-unit allowances, so the combined length is 12,300. Keep input lengths in the same unit. Every response distinguishes its implementation basis and states that runtime parity is unverified.

`example:job` combines the supported primitives into a synthetic planar estimate: a 10 m square with a 2 m square hole gives 96 m² and 48 m of boundary; one 10 m edge becomes two 5,075 mm pieces with a 150 mm joint allowance. Invented material/labour prices and explicit markups/tax then produce 78,454 cents. Each step retains its provenance. This example demonstrates the new composition policy; it is not an imported native job, a supplier quotation or a reconstruction of the full Roof Wizard estimate pipeline.

```mermaid
flowchart LR
  G[Planar measurements and unit conversion] --> M[Material lines with invented prices]
  P[Edge length and piece splitting] --> M
  G --> R[Quantity-based rate band]
  G --> L[Labour lines]
  R --> L
  M --> Q[Explicit new markup and tax policy]
  L --> Q
```

## Implemented operations

All calculations use `POST /v1/calculate/OPERATION`. Pure functions are also exported by `src/calculations.mjs`; the CLI accepts an operation name and a JSON filename.

[Typed function definitions](src/calculations.d.mts) describe every implemented input and result, including the provenance wrapper returned by `calculate`. These are authored TypeScript declarations for this reconstruction, not recovered native headers. Runtime numeric bounds and geometric preconditions still apply.

| Operation | JSON input | Implemented behavior / evidence |
|---|---|---|
| `round-quantity` | `{"value":2.011}` | Truncate, then increment when absolute fractional difference exceeds 0.01. Retains the unusual negative-input behavior. Address `0x00899650`. |
| `rate-band` | `{"quantity":15,"thresholds":[10,20,30],"rates":[5,4,3]}` | Returns one-based band 2 and rate 4. Reverse threshold scan with 0.001 tolerance; empty tables return zero. The caller supplies a selected matrix row. Address `0x00d5eac0`. |
| `category-allowance` | `{"category":23,"settings":{"0x540":150}}` | Reads the recovered category's field offset; unknown categories return zero. Missing known fields are errors. Address `0x008627a0`. |
| `split-pieces` | See example above | Modes 0/1 implement allowance-adjusted equalized/fixed-stock paths. Modes 2–4 retain the initial split. Initial division uses truncated integer operands, not floating ceiling. Address `0x0094add0`. |
| `normalize-lengths` | `{"lengths":[10.05,10.2],"increment":1}` | Returns `[10,11]`, using `trunc((0.9*increment+length)/increment)*increment`. Zero increment retains inputs. Imperial branch is explicitly unavailable. Address `0x0086c1b0`. |
| `convert-measurement` | `{"value":304.8,"dimension":"length","system":"imperial"}` | Returns one foot; also supports area and metric output. Unit names are inferred from constants, not recovered vendor enum names. Address `0x00d3b350`. |
| `stock-candidate-score` | `{"primaryCount":2,"primaryLength":6,"secondaryCount":1,"secondaryLength":3}` | Returns `sqrt(1.5)`. Preserves the asymmetric expression at `0x00849870`; it is not replaced with standard deviation. |
| `contains-stock-length` | `{"value":6,"lengths":[3,0,6]}` | Returns false: a near-zero entry terminates the search. Match tolerance is strictly less than 0.001. Address `0x00833c40`. |
| `stock-candidates` | `{"runLength":10000,"stockLengths":[3000,6000]}` | Generates repeated-primary plus at most one-secondary candidates. Retains the one-unit remainder tolerance and input order. Returns no selected optimum because ranking is unresolved. Address `0x00879320`. |
| `accumulate-labour-line` | See contract below | Appends or merges bounded labour records, with distinct skip/capacity outcomes. Address `0x00d63130`. |
| `find-rate-item` | `name` plus exactly 100 `names` slots, including unused empty strings | Exact case-sensitive first match; one-based index, or zero when absent. Address `0x00be1260`. |
| `measure-planar-loops` | `{"loops":[[[0,0],[10,0],[10,10],[0,10]],[[1,1],[3,1],[3,3],[1,3]]]}` | Inner planar arithmetic from `gr_area`: area 96, boundary length 48, centroid `[5.125,5.125]`. First loop is exterior; remaining loops are holes. Caller must supply valid non-overlapping loops. Native CAD projection and topology validation are not implemented. |
| `read-dab-directory` | `dataBase64` and optional `typeMask` (default 15) | Reads tagged LFILE/NFILE directory blocks, entry names, flags and uninterpreted metadata. Does not decode geometry. Reconstructed from `Read_Database.exe` address `0x00401940`; response carries that binary's distinct hash. |
| `quote-lines` | `{"lines":[{"unitPriceCents":101,"quantityMilli":500}]}` | Returns 51 cents for half a unit. **New API policy**, not a recovered vendor quotation formula. Each line rounds half up using exact integer arithmetic. No tax, markup, waste or labour aggregation is inferred. |
| `quote-summary` | See `examples/historical-quote-summary.json` | Applies explicit category markups and tax to caller-supplied subtotals. A new rounding policy matches one 1999 tutorial screenshot; it is not recovered current-version aggregation code. |

The recovered calculation operations reproduce bounded static observations with explicit API contracts. They do not establish the surrounding feature's full behavior. The quote-line operation supplies a useful new composition primitive and is labeled separately.

`quote-summary` accepts material/labour subtotals in integer cents and three rates in integer basis points (100 basis points = 1%). Marked category totals are rounded half up separately; tax is then rounded half up on their sum. The historical input returns material 966,388 cents, labour 886,722 cents, tax 185,311 cents and total 2,038,421 cents. The 10% tax rate is inferred from the displayed amounts. Matching that example does not resolve hidden intermediate precision or prove the native rounding order. See [comparison-case evidence](../artifacts/roof-wizard/backend/COMPARISON-CASES.md).

## DAB directory inspection

For local DAB files, `node src/cli.mjs --dab "C:/path/example.dab"` avoids manually encoding the file. This command reads the file and prints JSON without modifying it. The parser accepts at most 8 MiB, complete 512-byte blocks and at most 4,096 directory blocks. The HTTP endpoint remains subject to its smaller 256 KiB request limit. Unknown legacy layouts, cycles, unaligned links and out-of-range links fail explicitly. Names preserve bytes through Latin-1; the original Windows code page remains unresolved. See [DAB format evidence](../artifacts/roof-wizard/backend/DAB-DIRECTORY-CONTRACT.md).

## Labour accumulator input

```json
{"rows":[],"description":"Ridge","quantity":3,"alternateQuantity":8,"rate":5,"mode":0,"skipMarker":"","nonMergeDescription":"Caller-supplied localized exclusion"}
```

Each existing row has `description`, `quantity`, `rate` and `amount`. Mode 1 uses the alternate quantity; a nonempty marker skips the operation. Matching names and rates can update several rows. The reconstructed merge preserves the stored amount rather than silently recalculating it, as observed in this helper. The localized nonmerge description must be supplied explicitly. See [labour evidence](../artifacts/roof-wizard/backend/LABOUR-CONTRACTS.md).

Stock candidate output exposes raw numeric candidates before the native string-formatting stage; it does not reproduce candidate-string formatting or the later ranking pass. A remainder of 0.5 can therefore appear as negative excess (underfill), rather than being hidden.

## Metadata endpoints

- `GET /health`: service/version and parity status.
- `GET /v1/capabilities`: implemented low-level operations plus all 169 documented capability groups across 19 modules. No full product feature is marked complete merely because a helper exists.
- `GET /v1/data-definitions`: the extracted 26 configuration declarations and 36 report mappings. These are declarations and bindings, not complete file parsers or a report renderer.

Errors are JSON. Invalid inputs return 422, unknown/unimplemented calculation rules 501, wrong content type 415, oversized requests 413, and missing routes 404. The service checks the loopback Host and rejects foreign browser origins. These controls do not turn it into an authenticated production server.

## Deliberate supported-domain limits

The public wrapper rejects nonfinite numbers, native integer overflow ranges, oversized arrays, zero-piece divisions and potentially nonterminating allowance loops. Those rejections are new defensive API behavior, not a claim that the native program checks them. Splitting accepts nonnegative inputs, stock/run lengths up to 2,147,483,647, and at most one million pieces. It does not implement the native's ambiguous `stockLength > 1e12` path. Rate tables are limited to ten bands; the complete native row-selection and allocation contract is unknown. Native floating-point execution and JavaScript arithmetic may differ at exact rounding boundaries.

Unit conversion accepts finite nonnegative JavaScript numbers without applying the splitting helper's integer range. For example, 10,000,000,000 mm² converts to 10,000 m². This remains a floating-point operation rather than an exact-decimal accounting operation.

## Verification and remaining work

The test suite covers tolerance boundaries, negative rounding, integer-division differences, per-joint allowances, rate fallback, unknown categories, mutation avoidance, invalid/overflow inputs, exact cent arithmetic and real HTTP requests. A deterministic grid checks length conservation for equalized splits. These tests verify this implementation against the documented recovered rules; none are differential tests against the running application.

Still missing: a complete roof/plane solver, topology and edit history, complete stock-selection ranking, nesting/offcuts, all material and labour calculations, final quotation ordering, solar physics, original database/file interoperability, report rendering, project persistence and production identity/authorization. The recovered code corpus contains relevant routines, but many contracts remain ambiguous. A full equivalent replacement requires resolving those contracts and comparing controlled projects against Roof Wizard outputs. Returning a fabricated result for these features would conceal the gap, so unsupported rules fail explicitly.

See [the backend investigation guide](../artifacts/roof-wizard/backend/BACKEND-GUIDE.md), [detailed calculation contracts](../artifacts/roof-wizard/backend/ADDITIONAL-FUNCTION-CONTRACTS.md), [roof geometry observations](../artifacts/roof-wizard/backend/ROOF-GEOMETRY-CONTRACTS.md), and [estimating evidence](../artifacts/roof-wizard/docs/ESTIMATING-ALGORITHMS.md).
