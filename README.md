# RoofUs · P12CU

[Live workspace](https://erp.seanharris.net/workspace) · [Sample company](https://erp.seanharris.net/demo) · [Developer setup and troubleshooting](MODEL-HANDOFF-START-HERE.md)

**Developer handoff · December 12, 2026.** This source tree tracks the December 7 deployment through PostgreSQL migration 174, with local startup, testing and packaging fixes. The current source is in this repository. The ZIP files are archived snapshots.

## Start the demo

Use **Node.js 24** with npm. For a fresh checkout, run

```sh
git clone https://github.com/seanvanderstorm-max/ERP.git
cd ERP
npm ci
npm run dev
```

Open the local address printed by Vite. With no API proxy configured, the root opens `/demo`. The sample uses synthetic records in browser storage. No database or password is needed. Stop the server with Ctrl+C.

## Check the project

```sh
npm run check
```

This builds the web client, runs the client tests, installs the locked API dependencies in `services/roof-api` and compiles the TypeScript service. The database and browser checks are separate. Follow [the developer guide](MODEL-HANDOFF-START-HERE.md) for those or to run the protected workspace locally.

## Scope

RoofUs connects customer and job records, estimating, contracts, purchasing, production, billing, collections and accounting review. The protected workspace uses server permissions, PostgreSQL and OpenID Connect. Existing access is required on the hosted site.

The [release record](docs/rollout/PHASE-12CU-RELEASE-HISTORY.md) describes the deployed baseline. The plan was administratively closed on December 7. Company-data use, document-scanner qualification and authoritative financial posting remain gated. Use only synthetic records in development. Live data, passwords, private keys, machine state and deployment credentials are excluded.

Earlier documents in this repository are archived design and rollout notes. Use the setup instructions here for the current source.
