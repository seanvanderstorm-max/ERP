import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { databaseEnvironment } from '../config.js';

export type Migration = { name: string; sql: string };
export async function migrationFiles(): Promise<Migration[]> {
  const directory = fileURLToPath(new URL('../../../src/db/migrations/', import.meta.url));
  const names = (await readdir(directory)).filter(n => /^\d+_[\w-]+\.sql$/.test(n)).sort();
  if (!names.length) throw new Error('No migrations found');
  return Promise.all(names.map(async name => ({ name, sql: await readFile(resolve(directory, name), 'utf8') })));
}
export async function migrate(pool: Pool, files?: Migration[]) {
  const migrations = files ?? await migrationFiles();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(71301001)');
    await client.query('CREATE SCHEMA IF NOT EXISTS roof_ops');
    await client.query('REVOKE ALL ON SCHEMA roof_ops FROM PUBLIC');
    await client.query('CREATE TABLE IF NOT EXISTS roof_ops.schema_migration (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT clock_timestamp())');
    for (const file of migrations) {
      const checksum = createHash('sha256').update(file.sql).digest('hex');
      const existing = await client.query('SELECT checksum FROM roof_ops.schema_migration WHERE name=$1', [file.name]);
      if (existing.rowCount) {
        if (existing.rows[0].checksum !== checksum) throw new Error(`Migration checksum drift: ${file.name}`);
        continue;
      }
      await client.query(file.sql);
      await client.query('INSERT INTO roof_ops.schema_migration(name,checksum) VALUES($1,$2)', [file.name, checksum]);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const config = databaseEnvironment();
  const pool = new Pool({ connectionString: config.migrationUrl });
  try { await migrate(pool); console.log('Operational migrations verified/applied.'); } finally { await pool.end(); }
}
