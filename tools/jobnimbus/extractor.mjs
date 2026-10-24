// Read-only JobNimbus account extractor (Phase 5K). Library used by extract.mjs and tests.
// Only HTTP GET is ever issued. Raw response bytes are kept unchanged beside a hashed manifest,
// so later analysis never depends on schema inference as the sole copy.
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const ENGINE = 'jobnimbus-extract-v1';
export const DEFAULT_BASE = 'https://app.jobnimbus.com/api1';
/** Offset pagination on this API is bounded: from+size beyond 10,000 needs special handling that is not documented, so the run stops and says so. */
export const OFFSET_WINDOW = 10000;

// Endpoints confirmed by two independent open-source connectors (Airbyte source-jobnimbus; PostHog warehouse source).
// Nothing outside this catalog is requested: guessed endpoints are never probed.
export const CATALOG = [
  {family: 'contacts', path: '/contacts', paged: true, list: 'results', id: 'jnid'},
  {family: 'jobs', path: '/jobs', paged: true, list: 'results', id: 'jnid'},
  {family: 'tasks', path: '/tasks', paged: true, list: 'results', id: 'jnid'},
  {family: 'activities', path: '/activities', paged: true, list: 'results', id: 'jnid'},
  {family: 'files', path: '/files', paged: true, list: 'results', id: 'jnid', note: 'File metadata only; file bytes are not downloaded because no download endpoint is verified.'},
  {family: 'estimates', path: '/v2/estimates', paged: true, list: 'results', id: 'jnid'},
  {family: 'invoices', path: '/v2/invoices', paged: true, list: 'results', id: 'jnid'},
  {family: 'payments', path: '/payments', paged: true, list: 'results', id: 'jnid'},
  {family: 'budgets', path: '/budgets', paged: true, list: 'results', id: 'jnid'},
  {family: 'products', path: '/v2/products', paged: true, list: 'results', id: 'jnid'},
  {family: 'users', path: '/account/users', paged: false, list: 'users', id: 'id'},
  {family: 'settings', path: '/account/settings', paged: false, list: null, id: null, note: 'Single settings document (workflows, statuses, lead sources) kept whole.'},
];

const sha = b => createHash('sha256').update(b).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Base URL is fixed to JobNimbus; only a loopback URL is accepted as an override, for tests. */
export function checkedBase(base = DEFAULT_BASE) {
  const u = new URL(base);
  const ok = (u.protocol === 'https:' && u.host === 'app.jobnimbus.com' && u.pathname.replace(/\/$/, '') === '/api1') || (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname));
  if (!ok) throw new Error('Refusing to send the API key anywhere except app.jobnimbus.com/api1');
  return base.replace(/\/$/, '');
}

/** The key is read from the environment or a private local file and is never written, logged or returned. */
export async function loadKey(root, env = process.env) {
  if (env.JOBNIMBUS_API_KEY?.trim()) return env.JOBNIMBUS_API_KEY.trim();
  const file = path.join(root, '.private', 'jobnimbus', 'api-key.txt');
  const text = await fs.readFile(file, 'utf8').catch(() => null);
  const key = text?.replace(/^﻿/, '').trim();
  if (!key) throw Object.assign(new Error('No API key found. Save it in .private\\jobnimbus\\api-key.txt (see docs/rollout/PHASE-5K-JOBNIMBUS-RUNBOOK.md).'), {code: 'NO_KEY'});
  if (/\s/.test(key)) throw Object.assign(new Error('api-key.txt must contain only the key on one line.'), {code: 'BAD_KEY'});
  return key;
}

/** GET with bounded retries. 429/5xx retry with Retry-After or backoff; 4xx other than 429 is returned, never retried. */
export async function get(url, key, {fetchImpl = fetch, retries = 5, pause = sleep, backoffMs = 2000} = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try { res = await fetchImpl(url, {method: 'GET', headers: {Authorization: 'Bearer ' + key, Accept: 'application/json'}}); }
    catch (e) { if (attempt >= retries) return {status: 0, error: String(e.message || e), bytes: Buffer.alloc(0)}; await pause(backoffMs * 2 ** attempt); continue; }
    const bytes = Buffer.from(await res.arrayBuffer());
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const ra = Number(res.headers.get('retry-after'));
      await pause(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : backoffMs * 2 ** attempt);
      continue;
    }
    return {status: res.status, bytes, retries: attempt};
  }
}

const statusFor = s => s === 401 ? 'unauthorized' : s === 403 ? 'permission_blocked' : s === 404 ? 'not_available' : s === 429 ? 'rate_limited' : s === 0 ? 'network_error' : 'http_' + s;

/**
 * Extract every catalog family into runDir. Resumable: pages already recorded with a matching hash are reused, never refetched.
 * A family is "complete" only when every page was fetched and the record count agrees with the API's reported count.
 */
export async function extract({root, runDir, key, base = DEFAULT_BASE, size = 100, families = null, fetchImpl, pause, delayMs = 250, log = () => {}, now = () => new Date().toISOString()}) {
  base = checkedBase(base);
  if (!Number.isInteger(size) || size < 1 || size > 1000) throw new Error('Page size must be 1..1000');
  await fs.mkdir(runDir, {recursive: true});
  const runFile = path.join(runDir, 'run.json');
  const prior = JSON.parse(await fs.readFile(runFile, 'utf8').catch(() => 'null'));
  const run = prior ?? {engine: ENGINE, sourceSystem: 'jobnimbus', base, startedAt: now(), state: 'in_progress', readOnly: true, families: {}};
  if (prior && prior.base !== base) throw new Error('Resume must use the same source base URL');
  run.state = 'in_progress'; run.resumedAt = prior ? now() : undefined;
  const manifestFile = path.join(runDir, 'manifest.jsonl');
  const manifest = (await fs.readFile(manifestFile, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(l => JSON.parse(l));
  const save = () => fs.writeFile(runFile, JSON.stringify(run, null, 2) + '\n');
  await save();
  const selected = CATALOG.filter(c => !families || families.includes(c.family));
  for (const c of selected) {
    const fam = {family: c.family, path: c.path, note: c.note ?? null, pages: 0, records: 0, reportedCount: null, status: 'in_progress', duplicateIds: 0};
    run.families[c.family] = fam; await save();
    const pagesDir = path.join(runDir, 'pages', c.family); await fs.mkdir(pagesDir, {recursive: true});
    const recordsFile = path.join(runDir, 'records', c.family + '.jsonl'); await fs.mkdir(path.dirname(recordsFile), {recursive: true});
    await fs.writeFile(recordsFile, '');
    const ids = new Set();
    for (let from = 0; ; from += size) {
      if (c.paged && from >= OFFSET_WINDOW) { fam.status = 'partial_offset_window'; break; }
      const query = c.paged ? `?from=${from}&size=${Math.min(size, OFFSET_WINDOW - from)}` : '';
      const file = path.join(pagesDir, (c.paged ? String(from).padStart(6, '0') : 'single') + '.json');
      const done = manifest.find(m => m.family === c.family && m.query === query && m.status === 200);
      let bytes = done ? await fs.readFile(file).catch(() => null) : null;
      if (bytes && sha(bytes) !== done.sha256) bytes = null;
      if (!bytes) {
        if (delayMs) await (pause ?? sleep)(delayMs);
        const r = await get(base + c.path + query, key, {fetchImpl, pause});
        const entry = {family: c.family, path: c.path, query, status: r.status, bytes: r.bytes.length, sha256: sha(r.bytes), retries: r.retries ?? null, fetchedAt: now()};
        if (r.status !== 200) { manifest.push(entry); await fs.appendFile(manifestFile, JSON.stringify(entry) + '\n'); fam.status = statusFor(r.status); fam.httpStatus = r.status; break; }
        await fs.writeFile(file, r.bytes);
        manifest.push(entry); await fs.appendFile(manifestFile, JSON.stringify(entry) + '\n');
        bytes = r.bytes;
      }
      let body;
      try { body = JSON.parse(bytes.toString('utf8')); } catch { fam.status = 'unparseable_response'; break; }
      const list = c.list === null ? [body] : Array.isArray(body?.[c.list]) ? body[c.list] : null;
      if (!list) { fam.status = 'unexpected_shape'; break; }
      if (c.paged && Number.isSafeInteger(body.count)) fam.reportedCount = body.count;
      fam.pages++;
      let lines = '';
      for (const raw of list) {
        const sourceId = c.id ? (raw?.[c.id] == null ? null : String(raw[c.id])) : c.family;
        if (sourceId !== null) { if (ids.has(sourceId)) fam.duplicateIds++; ids.add(sourceId); }
        const json = JSON.stringify(raw);
        lines += JSON.stringify({sourceSystem: 'jobnimbus', family: c.family, sourceId, recordSha256: sha(json), page: query || 'single', raw}) + '\n';
        fam.records++;
      }
      await fs.appendFile(recordsFile, lines);
      if (!c.paged) { fam.status = 'complete'; break; }
      if (list.length === 0 || list.length < Math.min(size, OFFSET_WINDOW - from) || (fam.reportedCount !== null && from + list.length >= fam.reportedCount)) {
        fam.status = fam.reportedCount !== null && fam.records !== fam.reportedCount ? 'count_mismatch' : fam.records === 0 ? 'zero_records' : 'complete';
        break;
      }
    }
    if (fam.reportedCount !== null && fam.reportedCount > OFFSET_WINDOW && fam.status === 'complete') fam.status = 'partial_offset_window';
    fam.uniqueIds = ids.size;
    log(`${c.family}: ${fam.status} (${fam.records} records${fam.reportedCount !== null ? ' of ' + fam.reportedCount + ' reported' : ''})`);
    await save();
  }
  const statuses = Object.values(run.families).map(f => f.status);
  run.state = statuses.every(s => s === 'complete' || s === 'zero_records') ? 'complete' : 'incomplete';
  run.finishedAt = now();
  await save();
  await writeInventory(runDir, run);
  return run;
}

/** Human-readable and machine-readable inventory. Zero records and "could not read" are never the same thing. */
export async function writeInventory(runDir, run) {
  const rows = Object.values(run.families);
  const json = {engine: ENGINE, state: run.state, startedAt: run.startedAt, finishedAt: run.finishedAt, families: rows.map(f => ({family: f.family, status: f.status, records: f.records, reportedCount: f.reportedCount, uniqueIds: f.uniqueIds ?? null, duplicateIds: f.duplicateIds, pages: f.pages, note: f.note}))};
  await fs.writeFile(path.join(runDir, 'inventory.json'), JSON.stringify(json, null, 2) + '\n');
  const meaning = {complete: 'all pages read; count agrees', zero_records: 'readable, no records', partial_offset_window: 'more than 10,000 records; only the first 10,000 were read', count_mismatch: 'records read differ from the count JobNimbus reported', unauthorized: 'API key rejected', permission_blocked: 'key lacks permission for this area', not_available: 'endpoint not available for this account', rate_limited: 'still rate-limited after retries', network_error: 'network failure after retries', unexpected_shape: 'response did not have the expected list', unparseable_response: 'response was not JSON', in_progress: 'interrupted; rerun to resume'};
  const md = ['# JobNimbus extraction inventory', '', `Run state: **${run.state}** · started ${run.startedAt} · finished ${run.finishedAt ?? '-'}`, '', 'Read-only GET requests only. Raw responses are under `pages/`, one normalized line per record under `records/`, hashes in `manifest.jsonl`.', '', '| Area | Status | Records read | JobNimbus count | Duplicate IDs | Meaning |', '|---|---|---:|---:|---:|---|', ...rows.map(f => `| ${f.family} | ${f.status} | ${f.records} | ${f.reportedCount ?? '-'} | ${f.duplicateIds} | ${meaning[f.status] ?? f.status}${f.note ? ' — ' + f.note : ''} |`), ''];
  await fs.writeFile(path.join(runDir, 'inventory.md'), md.join('\n'));
}
