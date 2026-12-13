/** Synthetic qualification only; no live capture or production security claim. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {createCaptureScratch} from './helpers/capture-qualification.js';
import {tenantAWriter} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

const kind='bulk-import-v1:jobs';
const dest='00000000-0000-4000-8000-000000000001';
const receipt=(id:string)=>({accepted:1,mappings:[{sourceId:id,destinationId:dest}]});

test('oversized source IDs fail before expansion while exact UTF-16 boundaries stay valid',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{scratch=await createCaptureScratch(db.owner);const q=scratch.q,ctx=tenantAWriter;
  await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
  const run=(key:string,id:string)=>withScope(db.pool,ctx,async c=>{
   // This limit is deliberately set before the statement, not inside it.
   await c.query("SET LOCAL statement_timeout = '5s'");
   return c.query(`SELECT ${q}.capture($1,$2,$3::jsonb) AS result`,[kind,key,JSON.stringify(receipt(id))]);
  });
  for(const [key,id] of [['ascii','A'.repeat(512)],['bmp','雪'.repeat(512)],['astral','😀'.repeat(256)]] as const)
   assert.equal((await run(key,id)).rows[0].result,'captured');
  for(const [key,id] of [['too-many-ascii','A'.repeat(513)],['too-many-bmp','雪'.repeat(513)],['huge-ascii','x'.repeat(300000)],['huge-astral','😀'.repeat(50000)]] as const)
   await assert.rejects(run(key,id),/synthetic source too large/);
  // 257 astral code points are under the cheap code-point/byte ceilings but
  // exceed 512 JavaScript UTF-16 units, so the precise check must still run.
  await assert.rejects(run('too-many-astral','😀'.repeat(257)),/invalid capture/);
  await withScope(db.pool,ctx,async c=>{
   for(const table of ['receipt','marker','entry']){
    const r=await c.query(`SELECT count(*)::int n FROM ${q}.${table}`);
    assert.equal(r.rows[0].n,3,`${table} retains only the three valid captures`);
   }
  });
 }finally{await scratch?.dispose();await db.close();}
});

test('caller-set lock and statement limits stop blocked capture without partial rows',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createCaptureScratch>>|undefined,blocker:any;
 try{scratch=await createCaptureScratch(db.owner);const q=scratch.q,ctx=tenantAWriter;
  await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
  const config=await db.owner.query('SELECT proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=$1 AND p.proname=$2',[scratch.schema,'capture']);
  assert.ok(!(config.rows[0].proconfig as string[]).some((v:string)=>v.startsWith('lock_timeout=')),'function must not override the caller lock limit');
  blocker=await db.owner.connect();await blocker.query('BEGIN');
  await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  await blocker.query(`SELECT 1 FROM ${q}.scope WHERE tenant_id=$1 AND entity_id=$2 AND entity_kind='jobs' FOR UPDATE`,[ctx.tenantId,ctx.entityId]);
  try{
   await assert.rejects(withScope(db.pool,ctx,async c=>{
    // Set both before the capture statement. The caller's stricter lock
    // limit must win; a function override to 1 second would yield 57014.
    await c.query("SET LOCAL lock_timeout = '100ms'");
    await c.query("SET LOCAL statement_timeout = '500ms'");
    return c.query(`SELECT ${q}.capture($1,$2,$3::jsonb)`,[kind,'blocked',JSON.stringify(receipt('locked'))]);
   }),{code:'55P03'});
   // A caller may impose a shorter statement limit, but it must be set
   // before the capture statement starts. It is independent of lock_timeout.
   await assert.rejects(withScope(db.pool,ctx,async c=>{
    await c.query("SET LOCAL lock_timeout = '1s'");
    await c.query("SET LOCAL statement_timeout = '100ms'");
    return c.query(`SELECT ${q}.capture($1,$2,$3::jsonb)`,[kind,'statement-blocked',JSON.stringify(receipt('locked'))]);
   }),{code:'57014'});
  }finally{await blocker.query('ROLLBACK');blocker.release();blocker=undefined;}
  await withScope(db.pool,ctx,async c=>{
   for(const table of ['receipt','marker','entry'])assert.equal((await c.query(`SELECT count(*)::int n FROM ${q}.${table} WHERE key IN ('blocked','statement-blocked')`)).rows[0].n,0);
   await c.query("SET LOCAL lock_timeout = '100ms'");
   await c.query(`SELECT ${q}.capture($1,$2,$3::jsonb)`,[kind,'after-timeout',JSON.stringify(receipt('available'))]);
   assert.equal((await c.query("SELECT current_setting('lock_timeout') AS value")).rows[0].value,'100ms','function must retain caller setting');
  });
 }finally{if(blocker){await blocker.query('ROLLBACK');blocker.release();}await scratch?.dispose();await db.close();}
});
