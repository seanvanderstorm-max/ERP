# RoofUs · P12CU developer handoff

**December 12, 2026** · [Download the tested source ZIP](https://github.com/seanvanderstorm-max/ERP/raw/refs/heads/main/RoofUs-Source-P12CU-2026-12-12.zip) · [SHA-256](./RoofUs-Source-P12CU-2026-12-12.sha256) · [Live workspace](https://erp.seanharris.net/workspace) · [Demo](https://erp.seanharris.net/demo)

Use **RoofUs-Source-P12CU-2026-12-12.zip** for the current code. The top-level source folders in this repository and the P9BRN archive are earlier snapshots. GitHub’s “Code → Download ZIP” includes those older files. Use the dedicated download above.

1. Extract the archive into an empty directory and open the **RoofUs** folder inside it.
2. Use **Node.js 24** with npm. Run the following commands from the folder containing the extracted package.json.

```sh
npm ci
npm run dev
```

3. Open the local address Vite prints. The demo runs on sample records without a login. Stop it with Ctrl+C.
4. Use `npm run check` to build both packages and run the web tests. For PostgreSQL, sign-in and browser testing, follow **MODEL-HANDOFF-START-HERE.md inside the ZIP**.

The December 7 deployment runs P12CU through migration 174. This developer handoff fixes local startup and test portability. Use synthetic data only. Production credentials, company records and private operating evidence are excluded.

**SHA-256** `64a9314b7f76ec1e413eecd13a2bf9ee137eb097946bdf44e2521190510f2fbf`

[Earlier repository notes](https://github.com/seanvanderstorm-max/ERP/blob/e8a385d651dad7a2997beb4817118cd2fe0e5903/README.md)
