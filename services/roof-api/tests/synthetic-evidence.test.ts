import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {basename,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {writeSyntheticEvidence} from './helpers/synthetic-evidence.js';

test('synthetic test reports are isolated and never overwrite prior results',async()=>{
 const [one,two]=await Promise.all([
  writeSyntheticEvidence('phase5e-restore-verification.json','first synthetic result'),
  writeSyntheticEvidence('phase5e-restore-verification.json','second synthetic result')
 ]);
 assert.notEqual(one,two);
 assert.equal(basename(dirname(one)),'test-evidence');
 const here=dirname(fileURLToPath(import.meta.url));
 const root=basename(dirname(here))==='dist'?resolve(here,'../..'):resolve(here,'..');
 assert.equal(dirname(one),resolve(root,'.local','test-evidence'));
 assert.equal(await readFile(one,'utf8'),'first synthetic result');
 assert.equal(await readFile(two,'utf8'),'second synthetic result');
 for(const name of ['../phase5e.json','/tmp/report.json','report.txt','../../docs/rollout/a.json'])
  await assert.rejects(writeSyntheticEvidence(name,'must not be written'));
});
