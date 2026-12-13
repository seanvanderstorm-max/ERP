import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Fastify from 'fastify';
import {registerWeb} from '../src/http/web.js';

test('local inspection evidence and arbitrary private files are not served',async()=>{
  const root=await mkdtemp(join(tmpdir(),'roof-public-evidence-'));
  const app=Fastify();
  try{
    await mkdir(join(root,'assets'));
    await writeFile(join(root,'index.html'),'public');
    await writeFile(join(root,'rea-evidence.json'),'{"status":"partial"}');
    await writeFile(join(root,'private.json'),'PRIVATE_SENTINEL');
    await registerWeb(app,root);
    const evidence=await app.inject('/rea-evidence.json');
    assert.equal(evidence.statusCode,404);
    assert.ok(!evidence.body.includes('partial'));
    const privateFile=await app.inject('/private.json');
    assert.equal(privateFile.statusCode,404);
    assert.ok(!privateFile.body.includes('PRIVATE_SENTINEL'));
  }finally{
    await app.close();
    await rm(root,{recursive:true,force:true});
  }
});
