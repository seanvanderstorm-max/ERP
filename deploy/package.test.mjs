import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { allowedPackagePath, createPackage, packageFiles, validatePackageEntries } from './package.mjs';

const required = ['package.json', 'package-lock.json', 'index.html', 'vite.config.js', 'src/app.jsx', 'public/icon.svg', 'docs/public.md', 'db/schema.sql',
  'tools/prepare-public.mjs', 'deploy/Dockerfile', 'services/roof-api/package.json', 'services/roof-api/package-lock.json', 'services/roof-api/tsconfig.json',
  'services/roof-api/src/server.ts', 'services/roof-api/scripts/bootstrap.ts', 'services/roof-api/tests/test.ts', 'services/roof-api/.env.example'];
function fixture() {
  const base = mkdtempSync(resolve(tmpdir(), 'roofus-package-test-'));
  function write(path, data = 'synthetic fixture') { const absolute = resolve(base, path); mkdirSync(resolve(absolute, '..'), { recursive: true }); writeFileSync(absolute, data); }
  required.forEach(path => write(path));
  return { base, write, close() {
    const rel = relative(resolve(tmpdir()), base);
    assert.ok(rel.startsWith('roofus-package-test-') && !rel.startsWith('..' + sep) && !isAbsolute(rel), 'cleanup must stay inside its temporary fixture');
    rmSync(base, { recursive: true, force: true });
  } };
}

test('deployment archive contains required Docker inputs and excludes nested credentials, data and unapproved roots', () => {
  const f = fixture();
  try {
    const rejected = ['deploy/.local/local.env', 'deploy/.local/backups/company.dump', 'deploy/sub/.env.production', 'services/roof-api/.local/development.env',
      'src/.private/token', 'src/node_modules/dependency.js', 'src/dist/bundle.js', 'deploy/owner.key', 'deploy/id_ed25519', 'deploy/cookies.json', 'deploy/local.env', 'deploy/backups/company.sql',
      'tools/rea/private.json', 'tools/data/company.sqlite', 'tools/data/company.db', 'public/credentials.json', '.private/export.csv', 'reports/research.md'];
    rejected.forEach(path => f.write(path, 'DO NOT PUBLISH'));
    const files = packageFiles(f.base);
    assert.deepEqual(files, [...required].sort());
    // Normal auth/session source modules remain build inputs.
    assert.equal(allowedPackagePath('services/roof-api/src/auth/session.ts'), true);
    const output = resolve(f.base, 'release.tar.gz');
    const result = createPackage(f.base, output);
    assert.equal(result.files, required.length);
    const listing = spawnSync('tar', ['-tzf', output], { encoding: 'utf8' });
    assert.equal(listing.status, 0, listing.stderr);
    const entries = listing.stdout.split(/\r?\n/).filter(Boolean);
    assert.deepEqual(entries, [...required].sort());
    assert.throws(() => createPackage(f.base, output), /existing deployment archive/);
  } finally { f.close(); }
});

test('validation fails closed for path traversal, absolute paths, extra or missing files and duplicate entries', () => {
  for (const path of ['../.env', '/opt/.env', 'src/../.env', 'src/a\nb', 'src/a\\b', 'C:/private', 'src/.env', 'src/.env.test', 'deploy/.LOCAL/state.json']) assert.equal(allowedPackagePath(path), false, path);
  assert.equal(allowedPackagePath('services/roof-api/.env.example'), true);
  const expected = ['src/app.jsx'];
  for (const entries of [[], ['src/app.jsx', 'deploy/.env'], ['src/app.jsx', 'src/app.jsx'], ['src/other.jsx']]) assert.throws(() => validatePackageEntries(entries, expected), /manifest/);
  validatePackageEntries(expected, expected);
});

test('source symlinks cannot lead deployment packaging outside the checkout', t => {
  const f = fixture();
  try {
    // Directory junctions do not need Windows developer-mode symlink privileges.
    try { symlinkSync(resolve(f.base, 'docs'), resolve(f.base, 'src', 'linked'), process.platform === 'win32' ? 'junction' : 'dir'); }
    catch (error) {
      if (error.code !== 'EPERM') throw error;
      t.skip('This Windows sandbox denies creating symlinks/junctions (EPERM); rejection code remains unverified here.');
      return;
    }
    assert.throws(() => packageFiles(f.base), /symlink/);
    const output = resolve(f.base, 'release.tar.gz');
    assert.throws(() => createPackage(f.base, output), /symlink/);
    assert.equal(existsSync(output), false);
  } finally { f.close(); }
});
