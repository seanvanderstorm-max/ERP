import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { migrate, migrationFiles } from '../src/db/migrate.js';
import { databaseEnvironment } from '../src/config.js';

test('migrations are repeatable, reject checksum drift, and restrict the runtime role', async () => {
  const config = databaseEnvironment();
  const owner = new Pool({ connectionString: config.migrationUrl });
  const runtime = new Pool({ connectionString: config.databaseUrl });
  try {
    assert.ok(config.testDatabase);
    await migrate(owner);
    const first = await owner.query('SELECT name, checksum FROM roof_ops.schema_migration ORDER BY name');
    await migrate(owner);
    assert.deepEqual((await owner.query('SELECT name, checksum FROM roof_ops.schema_migration ORDER BY name')).rows, first.rows);
    const files = await migrationFiles();
    await assert.rejects(migrate(owner, files.map((f, i) => i ? f : { ...f, sql: f.sql + '\n-- drift' })), /checksum/i);
    const role = (await runtime.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
    assert.equal(role.rolsuper, false);
    assert.equal(role.rolbypassrls, false);
    await assert.rejects(runtime.query('CREATE TABLE roof_ops.forbidden_test (id int)'), /permission denied/i);
    const owned = await runtime.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='roof_ops' AND tableowner=current_user");
    assert.equal(owned.rows[0].n, 0);
  } finally { await runtime.end(); await owner.end(); }
});
