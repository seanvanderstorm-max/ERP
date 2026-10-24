import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/http/app.js';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest} from './helpers/principals.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
test('HTTP routes enforce authentication, input contracts, idempotency and revisions',async()=>{
  const db=await setupDatabase();const app=createApp({pool:db.pool,authenticate:authenticateTest});
  try{
    const url='/v1/operating-records/customers';
    assert.equal((await app.inject({method:'GET',url})).statusCode,401);
    assert.equal((await app.inject({method:'POST',url,headers:{authorization:'Bearer a-reader','idempotency-key':'reader'},payload:{displayName:'Denied'}})).statusCode,403);
    const headers={authorization:'Bearer a-writer','idempotency-key':'http-a'};
    const invalid=await app.inject({method:'POST',url,headers,payload:{displayName:'No',tenantId:randomUUID()}});
    assert.equal(invalid.statusCode,400);
    const first=await app.inject({method:'POST',url,headers,payload:{displayName:'Synthetic HTTP'}});
    assert.equal(first.statusCode,201);const body=first.json();
    const retry=await app.inject({method:'POST',url,headers,payload:{displayName:'Synthetic HTTP'}});
    assert.equal(retry.statusCode,200);assert.deepEqual(retry.json(),body);
    assert.equal((await app.inject({method:'GET',url:`${url}/${body.record.id.toUpperCase()}`,headers})).statusCode,200);
    assert.equal((await app.inject({method:'POST',url,headers,payload:{displayName:'Changed'}})).statusCode,409);
    assert.equal((await app.inject({method:'GET',url:`${url}/${body.record.id}`,headers:{authorization:'Bearer b-writer','x-tenant-id':body.record.tenantId}})).statusCode,404);
    const edit={method:'PATCH' as const,url:`${url}/${body.record.id}`,headers:{authorization:'Bearer a-writer','if-match':'"1"'},payload:{displayName:'Edited HTTP'}};
    const updated=await app.inject(edit);assert.equal(updated.statusCode,200);assert.equal(updated.json().record.revision,2);
    assert.equal((await app.inject(edit)).statusCode,409);
    assert.equal((await app.inject({...edit,headers:{authorization:'Bearer a-writer','if-match':'1junk'}})).statusCode,400);
    assert.equal((await app.inject({method:'GET',url:url+'?limit=101',headers})).statusCode,400);
    assert.equal((await app.inject({method:'GET',url:url+'?secret=bad',headers})).statusCode,400);
    assert.equal((await app.inject({method:'POST',url,headers:{...headers,'idempotency-key':'huge'},payload:{displayName:'x'.repeat(300000)}})).statusCode,413);
    assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,200);
    const organization=await app.inject({method:'GET',url:'/v1/operating-records/scope',headers});
    assert.equal(organization.statusCode,200);assert.equal(organization.json().tenants.length,1);assert.equal(organization.json().branches.length,1);
    const address=await app.listen({host:'127.0.0.1',port:0});
    assert.equal((await fetch(address+'/health')).status,200);
    const startup=spawnSync(process.execPath,['dist/src/server.js'],{encoding:'utf8'});
    assert.notEqual(startup.status,0);assert.match(startup.stderr,/authenticator/i);
    assert.ok(!startup.stderr.includes(process.env.DATABASE_URL!));
  }finally{await app.close();await db.close();}
});
test('a reachable unmigrated database is not ready for record traffic',async()=>{
  const url=new URL(databaseEnvironment().databaseUrl);url.pathname='/postgres';
  const pool=new Pool({connectionString:url.href});
  const app=createApp({pool,authenticate:authenticateTest});
  try{assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,503);}
  finally{await app.close();await pool.end();}
});
