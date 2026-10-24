// Usage (from the project folder):  node tools/jobnimbus/extract.mjs [--resume <run-id>] [--families contacts,jobs] [--size 100]
// Reads the key from JOBNIMBUS_API_KEY or .private/jobnimbus/api-key.txt. Writes only under .private/jobnimbus/runs/.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {extract, loadKey, CATALOG} from './extractor.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2), opt = n => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const resume = opt('resume'), families = opt('families')?.split(',').map(s => s.trim()).filter(Boolean), size = Number(opt('size') ?? 100);
if (families) for (const f of families) if (!CATALOG.some(c => c.family === f)) { console.error('Unknown area: ' + f + '. Known: ' + CATALOG.map(c => c.family).join(', ')); process.exit(2); }
if (resume && !/^[0-9TZ-]+$/.test(resume)) { console.error('Invalid run id'); process.exit(2); }
const runId = resume ?? new Date().toISOString().replace(/[:.]/g, '-');
const runDir = path.join(root, '.private', 'jobnimbus', 'runs', runId);
try {
  const key = await loadKey(root);
  console.log('JobNimbus read-only extraction. Run: ' + runId);
  console.log('Saving to: ' + runDir);
  const run = await extract({root, runDir, key, size, families, log: s => console.log('  ' + s)});
  console.log('\nRun state: ' + run.state.toUpperCase());
  console.log('Inventory: ' + path.join(runDir, 'inventory.md'));
  if (run.state !== 'complete') console.log('Some areas did not finish. To retry only what is missing, run again with:  --resume ' + runId);
  process.exit(run.state === 'complete' ? 0 : 1);
} catch (e) { console.error('\nStopped: ' + (e.message || e)); process.exit(1); }
