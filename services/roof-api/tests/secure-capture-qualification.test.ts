/** Marked synthetic PostgreSQL only. Not a production migration or capture path. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {createCaptureScratch} from './helpers/capture-qualification.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';

const receipt=(id:string)=>({accepted:1,mappings:[{sourceId:id,destinationId:'00000000-0000-4000-8000-000000000001'}]});
const kind='bulk-import-v1:jobs';
test('synthetic definer derives scoped projections atomically and runtime cannot write tables',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{s=await createCaptureScratch(db.owner);const q=s.q;
  for(const ctx of [tenantAWriter,tenantBWriter])await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
  const run=(ctx:typeof tenantAWriter,key:string,response:unknown)=>withScope(db.pool,ctx,c=>c.query(`SELECT ${q}.capture($1,$2,$3::jsonb) AS result`,[kind,key,JSON.stringify(response)]));
  assert.equal((await run(tenantAWriter,'a',receipt(' 001 雪😀 '))).rows[0].result,'captured');
  assert.equal((await run(tenantAWriter,'a',receipt(' 001 雪😀 '))).rows[0].result,'replayed');
  await assert.rejects(run(tenantAWriter,'a',receipt('different')));
  await assert.rejects(run(tenantAWriter,'bad',{accepted:2,mappings:[{sourceId:'first',destinationId:'00000000-0000-4000-8000-000000000001'},{sourceId:' ',destinationId:'bad'}]}));
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`INSERT INTO ${q}.receipt VALUES($1,$2,'s',$3,'k','{}'::jsonb)`,[tenantAWriter.tenantId,tenantAWriter.entityId,kind])),{code:'42501'});
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`INSERT INTO ${q}.marker VALUES($1,$2,'s',$3,'k',0)`,[tenantAWriter.tenantId,tenantAWriter.entityId,kind])),{code:'42501'});
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`INSERT INTO ${q}.entry VALUES($1,$2,'s',$3,'k',0,'forged','fake',$4)`,[tenantAWriter.tenantId,tenantAWriter.entityId,kind,'00000000-0000-4000-8000-000000000001'])),{code:'42501'});
  await withScope(db.pool,tenantAWriter,async c=>{const entries=await c.query(`SELECT source_id,source_digest FROM ${q}.entry`);assert.deepEqual(entries.rows,[{source_id:' 001 雪😀 ',source_digest:createHash('sha256').update(' 001 雪😀 ','utf8').digest('hex')}]);assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.receipt`)).rows[0].n,1);});
  await withScope(db.pool,tenantBWriter,async c=>assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.receipt`)).rows[0].n,0));
  assert.equal((await run(tenantBWriter,'a',receipt('other'))).rows[0].result,'captured');
 }finally{await s?.dispose();await db.close();}
});

test('server-side synthetic validation matches exact ID boundary and rolls back on errors',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{s=await createCaptureScratch(db.owner);const q=s.q,ctx=tenantAWriter;
  await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
  const run=(key:string,response:unknown)=>withScope(db.pool,ctx,c=>c.query(`SELECT ${q}.capture($1,$2,$3::jsonb) AS result`,[kind,key,JSON.stringify(response)]));
  assert.equal((await run('astral-512',receipt('😀'.repeat(256)))).rows[0].result,'captured');
  for(const [key,response] of [['astral-514',receipt('😀'.repeat(257))],['trim',receipt('\u00a0\ufeff\u2009')],['wrong', {accepted:'1',mappings:[]}],['count-only-reviewed',{accepted:1}]] as const){
   if(key==='count-only-reviewed')await assert.rejects(withScope(db.pool,ctx,c=>c.query(`SELECT ${q}.capture($1,$2,$3::jsonb)`,['bulk-reviewed-jobs-v1',key,JSON.stringify(response)])));
   else await assert.rejects(run(key,response));
  }
  await assert.rejects(run('duplicate',{accepted:2,mappings:[{sourceId:'x',destinationId:'00000000-0000-4000-8000-000000000001'},{sourceId:'x',destinationId:'00000000-0000-4000-8000-000000000002'}]}));
  await withScope(db.pool,ctx,async c=>assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.receipt`)).rows[0].n,1));
 }finally{await s?.dispose();await db.close();}
});

test('concurrent captures serialize and caller rollback leaves neither receipt nor projection',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;let second:Pool|undefined;
 try{s=await createCaptureScratch(db.owner);const q=s.q,ctx=tenantAWriter;
  await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
  second=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});
  const run=(pool:Pool)=>withScope(pool,ctx,c=>c.query(`SELECT ${q}.capture($1,$2,$3::jsonb) AS result`,[kind,'race',JSON.stringify(receipt('exact'))]));
  const outcomes=await Promise.all([run(db.pool),run(second)]);
  assert.deepEqual(outcomes.map(x=>x.rows[0].result).sort(),['captured','replayed']);
  await assert.rejects(withScope(db.pool,ctx,async c=>{await c.query(`SELECT ${q}.capture($1,$2,$3::jsonb)`,[kind,'abort',JSON.stringify(receipt('rollback'))]);throw Error('caller rollback');}),/caller rollback/);
  await withScope(db.pool,ctx,async c=>{for(const table of ['receipt','marker','entry']){const r=await c.query(`SELECT count(*)::int AS n FROM ${q}.${table} WHERE key='abort'`);assert.equal(r.rows[0].n,0);}});
 }finally{await second?.end();await s?.dispose();await db.close();}
});
