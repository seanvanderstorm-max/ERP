import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest} from './helpers/principals.js';
import {createApp} from '../src/http/app.js';
import {registerWeb} from '../src/http/web.js';

test('web serving exposes only fixed entries and validated public assets; API misses stay JSON',async()=>{
  const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:authenticateTest});
  const root=resolve('.local/phase1d-web-test');await mkdir(root+'/assets',{recursive:true});
  await writeFile(root+'/index.html','<!doctype html><html><body>PUBLIC TEST ENTRY</body></html>');await writeFile(root+'/assets/test.js','/* public test asset */');await writeFile(root+'/.env','PRIVATE_TEST_SENTINEL');
  await mkdir(root+'/docs',{recursive:true});await writeFile(root+'/docs/README.md','Public demo documentation');
  const moduleBody='export function verifyControllerHandoff() { return true; }\n';
  await writeFile(root+'/assets/verify-wip-controller-handoff-TestHash.mjs',moduleBody);
  try{
    await registerWeb(app,root);
    for(const path of ['/','/workspace','/demo']){const response=await app.inject(path);assert.equal(response.statusCode,200);assert.match(response.headers['content-type']!,/text\/html/);}
    assert.equal((await app.inject('/assets/test.js')).statusCode,200);
    const module=await app.inject('/assets/verify-wip-controller-handoff-TestHash.mjs');
    assert.equal(module.statusCode,200);assert.match(module.headers['content-type']!,/javascript/);assert.equal(module.body,moduleBody);
    assert.equal((await app.inject('/docs/README.md')).statusCode,200);
    for(const path of ['/.env','/v1/absent','/auth/absent','/workspace/.env','/services/roof-api/.local/development.env']){const response=await app.inject(path);assert.equal(response.statusCode,404);assert.match(response.headers['content-type']!,/application\/json/);assert.ok(!response.body.includes('PRIVATE_TEST_SENTINEL'));}
    assert.ok([400,404].includes((await app.inject('/assets/%2e%2e%2f.env')).statusCode));
    await assert.rejects(registerWeb(app,'relative/root'));
  }finally{await app.close();await db.close();}
});
