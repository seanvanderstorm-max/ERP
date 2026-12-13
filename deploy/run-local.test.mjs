import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const launcher = read('run-local.ps1');

test('local Docker only publishes proxy ports on host loopback and does not depend on the API to start Dex', () => {
  const config = read('compose.local.yaml');
  assert.deepEqual(config.match(/^\s+ports:.+$/gm)?.map(line => line.trim()), [
    'ports: ["127.0.0.1:8787:18787", "127.0.0.1:5556:15556"]',
  ]);
  assert.equal(config.match(/network_mode: "service:net"/g)?.length, 3);
  assert.doesNotMatch(config, /service:app|depends_on: \[app\]/);
  const bridge = read('Caddyfile.local');
  assert.match(bridge, /http:\/\/:18787\s*\{\s*reverse_proxy 127\.0\.0\.1:8787/);
  assert.match(bridge, /http:\/\/:15556\s*\{\s*reverse_proxy 127\.0\.0\.1:5556/);
  assert.match(launcher, /Read-Host .* -AsSecureString/);
  assert.match(launcher, /htpasswd -niBC 10 owner'/);
  assert.ok(launcher.includes('"DEX_OWNER_HASH=\'$hash\'"'));
});

const shell = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
const available = !spawnSync(shell, ['-NoProfile','-Command','exit 0']).error;
const fakeHash = '$2y$10$' + 'A'.repeat(53);
const mocks = String.raw`
$ErrorActionPreference = 'Stop'
function docker {
    $global:LASTEXITCODE = 0
    if ($args[0] -eq 'info') { return }
    $operation = $args[5..($args.Count-1)] -join ' '
    Write-Output "CALL $operation"
    if ($env:FAIL_AT -and $operation.Contains($env:FAIL_AT)) { $global:LASTEXITCODE = 2 }
}
function Start-Sleep { }
function Invoke-RestMethod {
    param([string]$Uri)
    Write-Host "GET $Uri"
    if ($Uri -like '*/openid-configuration') {
        if ($env:FAIL_AT -eq 'discovery') { return @{issuer='http://wrong.invalid'} }
        return @{issuer='http://127.0.0.1:5556/dex'}
    }
    if ($Uri -like '*/health') { return @{service='roof-operational-api';status='ok'} }
    if ($Uri -like '*/ready' -and $env:FAIL_AT -ne 'readiness') { return @{status='ready'} }
    return @{status='not-ready'}
}
function Start-Process { Write-Output "OPEN $args" }
& (Join-Path $PSScriptRoot 'run-local.ps1')
`;

test('launcher repairs legacy bcrypt once, waits for discovery, migrates and bootstraps before opening', {
  skip: !available && 'PowerShell is required for the launcher fixture'
}, () => {
  const base = mkdtempSync(join(tmpdir(), 'roofus-local-launcher-'));
  const folder = join(base, 'deploy');
  const local = join(folder, '.local');
  const env = join(local, 'local.env');
  const run = (failAt = '') => spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(folder, 'test.ps1')], {
    cwd: base, env: {...process.env, FAIL_AT: failAt}, encoding: 'utf8', timeout: 20000
  });
  try {
    mkdirSync(join(local, 'state'), {recursive: true});
    writeFileSync(join(local, 'state', 'company.json'), '{}');
    writeFileSync(join(folder, 'run-local.ps1'), launcher);
    writeFileSync(join(folder, 'test.ps1'), mocks);
    const old = 'KEEP=14\r\nDEX_OWNER_HASH=' + fakeHash + '\r\nDEX_OWNER_NAME=Test Owner\r\n';
    writeFileSync(env, old);
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.equal(readFileSync(env, 'utf8'), old.replace(fakeHash, "'" + fakeHash + "'"));
    const steps = ['stop dex app', 'up -d net db dex local-gateway', '/openid-configuration', 'up -d --build app',
      '/health', 'migrate.js', 'bootstrap-company.js', '/ready', 'OPEN http://127.0.0.1:8787/workspace'];
    let after = -1;
    for (const step of steps) {
      const next = first.stdout.indexOf(step);
      assert.ok(next > after, step + '\n' + first.stdout);
      after = next;
    }
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stdout, /stop dex app/);
    assert.equal(readFileSync(env, 'utf8'), old.replace(fakeHash, "'" + fakeHash + "'"));
    for (const [failAt, blocked] of [['discovery', 'up -d --build app'], ['migrate.js', 'bootstrap-company.js'],
      ['bootstrap-company.js', 'GET http://127.0.0.1:8787/ready'], ['readiness', 'OPEN']]) {
      const failed = run(failAt);
      assert.equal(failed.status, 1, failed.stderr);
      assert.ok(!failed.stdout.includes(blocked));
      assert.doesNotMatch(failed.stdout, /OPEN|RoofUs is running/);
    }
    writeFileSync(env, 'DEX_OWNER_HASH=malformed\n');
    const invalid = run();
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /Invalid local bcrypt hash/);
    assert.doesNotMatch(invalid.stdout, /CALL|OPEN/);
  } finally {
    rmSync(base, {recursive: true, force: true});
  }
});

test('first launch writes a matching owner ID and literal bcrypt hash without a Docker daemon', {
  skip: !available && 'PowerShell is required for the launcher fixture'
}, () => {
  const base = mkdtempSync(join(tmpdir(), 'roofus-first-launch-'));
  const folder = join(base, 'deploy');
  try {
    mkdirSync(folder);
    // Stub only interactive prompts and the external htpasswd subprocess.
    const fixture = launcher.replace('    $hash = Read-RoofUsOwnerHash', () => "    $hash = '" + fakeHash + "'");
    assert.notEqual(fixture, launcher);
    writeFileSync(join(folder, 'run-local.ps1'), fixture);
    writeFileSync(join(folder, 'test.ps1'), [
      "function Read-Host { if ($args[0] -like '*email*') { return 'dev@example.invalid' } return 'Test Owner' }",
      mocks,
    ].join('\n'));
    const run = spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(folder, 'test.ps1')], {
      cwd: base, env: {...process.env, FAIL_AT: ''}, encoding: 'utf8', timeout: 20000
    });
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stdout, /stop dex app/);
    assert.match(run.stdout, /OPEN http:\/\/127\.0\.0\.1:8787\/workspace/);
    const config = readFileSync(join(folder, '.local', 'local.env'), 'utf8').split(/\r?\n/);
    const owner = JSON.parse(readFileSync(join(folder, '.local', 'state', 'company.json'), 'utf8')).owner;
    assert.ok(config.includes('DEX_OWNER_USERID=' + owner.dexUserId));
    assert.ok(config.includes('DEX_ISSUER=' + owner.issuer));
    assert.ok(config.includes("DEX_OWNER_HASH='" + fakeHash + "'"));
    assert.ok(config.some(line => /^DATABASE_URL=postgresql:\/\/roof_ops_runtime:[a-f0-9]{48}@db:5432\/roofus$/.test(line)));
    assert.ok(config.some(line => /^MIGRATION_DATABASE_URL=postgresql:\/\/roof_ops_owner:[a-f0-9]{48}@db:5432\/roofus$/.test(line)));
  } finally {
    rmSync(base, {recursive: true, force: true});
  }
});

