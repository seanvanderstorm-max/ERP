# Roof delivery documents

Start with [Product specification](PRODUCT-SPECIFICATION.md): assumptions/decision register, complete persona matrix, prioritized backlog with acceptance contracts, vertical slice, metric catalog, roadmap and staffing/cost model.

- [Architecture decisions](ARCHITECTURE.md): weighted ERPNext/Odoo/original-core options, actual demo stack, proposed production stack and transaction boundary.
- [Domain model](DOMAIN-MODEL.md): entities/cardinalities, states, precision, immutable history, posting rules and numerical fixture definitions.
- [API/integration contracts](API-CONTRACTS.md): commands, auth/idempotency/revision/errors, provider mapping/retry/repair contract and AI proposal boundary.
- [Competitor matrix](COMPETITOR-MATRIX.md): exact product/module scope, current primary sources and open validation items.
- [REA integration](REA-INTEGRATION.md): real pinned CLI, generated analysis evidence, summary interface and optional MCP configuration example.
- [Operations](OPERATIONS.md): security, migration, restore/incident plan, verification matrix, load plan and customer/operator guide.
- [PostgreSQL foundation](../db/001_financial_foundation.sql): proposed financial schema with composite entity keys, ledger guards and forced RLS; not deployed or executed against PostgreSQL.
- [Migration CSV template](migration-template.csv): synthetic sample row for the proposed import format; not a live import connector.

The running app and its tests are a synthetic vertical slice. Documentation that says proposed, gate or required is a specification, not an implemented feature. The main repository README and release report identify actual commands, tests, deployment status and remaining implementation work.
