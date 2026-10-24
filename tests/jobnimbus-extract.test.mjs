import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {extract, loadKey, checkedBase, CATALOG, OFFSET_WINDOW} from '../tools/jobnimbus/extractor.mjs';

const KEY = 'test-key-SECRET-123';
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', ...headers}});
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'jn-'));
const rows = (n, prefix) => Array.from({length: n}, (_, i) => ({jnid: prefix + i, display_name: prefix + ' ' + i, total: 12.5}));
/** A fake account. Each family is data (array), a status code, or a function(from,size). */
function fake(families, calls = []) {
  return async (url, init) => {
    calls.push({url, method: init.method, auth: init.headers.Authorization});
    assert.equal(init.method, 'GET');
    const u = new URL(url), p = u.pathname.replace(/^\/api1/, ''), from = Number(u.searchParams.get('from') ?? 0), size = Number(u.searchParams.get('size') ?? 0);
    const c = CATALOG.find(c => c.path === p); const spec = families[c?.family];
    if (spec === undefined) return json(404, {error: 'not found'});
    if (typeof spec === 'number') return json(spec, {error: 'blocked'});
    if (typeof spec === 'function') return spec(from, size);
    if (!c.paged) return json(200, c.list ? {[c.list]: spec} : spec);
    return json(200, {count: spec.length, results: spec.slice(from, from + size)});
  };
}
const read = async (dir, f) => (await fs.readFile(path.join(dir, f), 'utf8'));
const lines = async (dir, f) => (await read(dir, f)).split('\n').filter(Boolean).map(l => JSON.parse(l));

test('pages every family read-only, keeps raw bytes with hashes, and never treats a blocked area as empty', async () => {
  const root = await tmp(), runDir = path.join(root, 'run'), calls = [];
  const run = await extract({root, runDir, key: KEY, size: 100, delayMs: 0, fetchImpl: fake({contacts: rows(250, 'c'), jobs: [], tasks: 403, users: [{id: 'u1'}], settings: {workflows: [{id: 1}]}}, calls)});
  assert.ok(calls.every(c => c.method === 'GET' && c.auth === 'Bearer ' + KEY && c.url.startsWith('http') === true));
  const f = run.families;
  assert.equal(f.contacts.status, 'complete'); assert.equal(f.contacts.records, 250); assert.equal(f.contacts.reportedCount, 250); assert.equal(f.contacts.pages, 3);
  assert.equal(f.jobs.status, 'zero_records'); assert.equal(f.tasks.status, 'permission_blocked'); assert.equal(f.activities.status, 'not_available');
  assert.equal(f.users.status, 'complete'); assert.equal(f.users.records, 1); assert.equal(f.settings.status, 'complete'); assert.equal(f.settings.records, 1);
  assert.equal(run.state, 'incomplete');
  const recs = await lines(runDir, 'records/contacts.jsonl'); assert.equal(recs.length, 250); assert.equal(new Set(recs.map(r => r.sourceId)).size, 250);
  assert.equal(recs[0].recordSha256, createHash('sha256').update(JSON.stringify(recs[0].raw)).digest('hex')); assert.equal(recs[0].raw.total, 12.5);
  for (const m of (await lines(runDir, 'manifest.jsonl')).filter(m => m.status === 200)) {
    const file = path.join(runDir, 'pages', m.family, (m.query ? String(new URLSearchParams(m.query.slice(1)).get('from')).padStart(6, '0') : 'single') + '.json');
    assert.equal(createHash('sha256').update(await fs.readFile(file)).digest('hex'), m.sha256);
  }
  const inv = await read(runDir, 'inventory.md'); assert.match(inv, /\| tasks \| permission_blocked \| 0 \|/); assert.match(inv, /\| jobs \| zero_records \|/);
  // The key never lands on disk.
  for (const entry of await fs.readdir(runDir, {recursive: true})) { const p = path.join(runDir, entry); if ((await fs.stat(p)).isFile()) assert.ok(!(await fs.readFile(p, 'utf8')).includes(KEY), entry); }
});

test('rate limiting honours Retry-After and then continues', async () => {
  const root = await tmp(), waits = []; let hits = 0;
  const run = await extract({root, runDir: path.join(root, 'run'), key: KEY, size: 100, delayMs: 0, families: ['contacts'], pause: async ms => { waits.push(ms); },
    fetchImpl: fake({contacts: (from, size) => ++hits === 1 ? json(429, {}, {'retry-after': '3'}) : json(200, {count: 5, results: rows(5, 'c').slice(from, from + size)})})});
  assert.equal(run.families.contacts.status, 'complete'); assert.deepEqual(waits, [3000]);
});

test('more than 10,000 records stops at the offset window and is reported partial, not complete', async () => {
  const root = await tmp(), big = rows(12000, 'j');
  const run = await extract({root, runDir: path.join(root, 'run'), key: KEY, size: 1000, delayMs: 0, families: ['jobs'], fetchImpl: fake({jobs: big})});
  assert.equal(run.families.jobs.status, 'partial_offset_window'); assert.equal(run.families.jobs.records, OFFSET_WINDOW); assert.equal(run.families.jobs.reportedCount, 12000); assert.equal(run.state, 'incomplete');
});

test('records disagreeing with the reported count are flagged; duplicate IDs are counted', async () => {
  const root = await tmp();
  const run = await extract({root, runDir: path.join(root, 'run'), key: KEY, size: 100, delayMs: 0, families: ['invoices'], fetchImpl: fake({invoices: () => json(200, {count: 3, results: [{jnid: 'a'}, {jnid: 'a'}]})})});
  assert.equal(run.families.invoices.status, 'count_mismatch'); assert.equal(run.families.invoices.duplicateIds, 1);
});

test('an interrupted run resumes from saved pages without refetching them', async () => {
  const root = await tmp(), runDir = path.join(root, 'run'), data = rows(250, 'c');
  let fail = true;
  const flaky = (from, size) => { if (from === 100 && fail) throw new Error('connection reset'); return json(200, {count: data.length, results: data.slice(from, from + size)}); };
  const first = await extract({root, runDir, key: KEY, size: 100, delayMs: 0, families: ['contacts'], pause: async () => {}, fetchImpl: fake({contacts: flaky})});
  assert.equal(first.families.contacts.status, 'network_error'); assert.equal(first.state, 'incomplete');
  fail = false; const calls = [];
  const second = await extract({root, runDir, key: KEY, size: 100, delayMs: 0, families: ['contacts'], fetchImpl: fake({contacts: flaky}, calls)});
  assert.equal(second.families.contacts.status, 'complete'); assert.equal(second.families.contacts.records, 250);
  assert.ok(!calls.some(c => new URL(c.url).searchParams.get('from') === '0'), 'saved first page is reused');
  assert.equal((await lines(runDir, 'records/contacts.jsonl')).length, 250);
});

test('the key is only sent to JobNimbus and is read from the private file', async () => {
  assert.throws(() => checkedBase('https://evil.example.com/api1'), /Refusing/);
  assert.throws(() => checkedBase('http://app.jobnimbus.com/api1'), /Refusing/);
  assert.equal(checkedBase('https://app.jobnimbus.com/api1/'), 'https://app.jobnimbus.com/api1');
  const root = await tmp();
  await assert.rejects(loadKey(root, {}), {code: 'NO_KEY'});
  await fs.mkdir(path.join(root, '.private', 'jobnimbus'), {recursive: true});
  await fs.writeFile(path.join(root, '.private', 'jobnimbus', 'api-key.txt'), '﻿  abc123  \r\n');
  assert.equal(await loadKey(root, {}), 'abc123');
  assert.equal(await loadKey(root, {JOBNIMBUS_API_KEY: ' envkey '}), 'envkey');
  await fs.writeFile(path.join(root, '.private', 'jobnimbus', 'api-key.txt'), 'two words');
  await assert.rejects(loadKey(root, {}), {code: 'BAD_KEY'});
});
