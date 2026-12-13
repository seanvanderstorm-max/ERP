// Run only against the disposable test DB prepared by the included local scripts.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const api = fileURLToPath(new URL('../services/roof-api/', import.meta.url));
process.chdir(api);
function fail(message) {
  console.error(message);
  process.exit(1);
}
const browser = process.argv[2] === 'browser';
if (process.argv.length !== (browser ? 3 : 2)) fail('Expected no argument or browser.');
if (!existsSync('dist/tests/pilot-history.test.js') || (browser && !existsSync('../../dist/index.html'))) {
  fail('Build both packages with npm run check at the project root first.');
}
if (!['.local/SYNTHETIC-ONLY', '.local/development.env', '.local/test.env'].every(existsSync)) {
  fail('Prepare the local test cluster and .local/test.env per MODEL-HANDOFF-START-HERE.md first.');
}
const local = parseEnv(readFileSync('.local/development.env', 'utf8'));
const test = parseEnv(readFileSync('.local/test.env', 'utf8'));
function localDatabase(value, role) {
  if (!value || !URL.canParse(value)) return false;
  const db = new URL(value);
  return db.protocol === 'postgresql:' && db.username === role && db.password &&
    db.host === '127.0.0.1:55439' && db.pathname === '/roof_phase2a_test' && !db.search && !db.hash;
}
if (!localDatabase(test.DATABASE_URL, 'roof_ops_runtime') ||
    !localDatabase(test.MIGRATION_DATABASE_URL, 'roof_ops_owner') ||
    test.ROOF_TEST_DATABASE !== 'roof_phase2a_synthetic') {
  fail('Refusing to reset anything outside the isolated local RoofUs fixture.');
}
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(?:PG|ROOF_|DATABASE_URL$|MIGRATION_DATABASE_URL$)/i.test(key) && key !== 'ROOF_CHROME') delete env[key];
}
Object.assign(env, {
  DATABASE_URL: test.DATABASE_URL,
  MIGRATION_DATABASE_URL: test.MIGRATION_DATABASE_URL,
  ROOF_TEST_DATABASE: test.ROOF_TEST_DATABASE,
  ROOF_BROWSER_SYNTHETIC: test.ROOF_TEST_DATABASE,
  NODE_ENV: 'test'
});
if (local.ROOF_PG_BIN) env.ROOF_PG_BIN = local.ROOF_PG_BIN;
const suites = [
  'bootstrap-company', 'identity', 'migration', 'scanner-startup', 'web',
  'pilot-authorization', 'p9io-operating-workflow', 'p9ht-operating-workflow',
  'qualified-clamav', 'pilot-history'
];
const args = browser ? ['tests/browser/verify-tenant-lifecycle.mjs', 'P12CU'] :
  ['--test', '--test-concurrency=1', ...suites.map(name => 'dist/tests/' + name + '.test.js')];
const child = spawnSync(process.execPath, args, { env, stdio: 'inherit' });
if (child.error) throw child.error;
process.exitCode = child.status ?? 1;
