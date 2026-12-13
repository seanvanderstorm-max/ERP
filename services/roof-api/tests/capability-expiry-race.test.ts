/** Synthetic-only concurrent expiry check; not a production authorization path. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {createCapabilityScratch,issueTestCapability} from './helpers/capability-qualification.js';
import {tenantAWriter} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

test('a synthetic capability expiring while the scope is locked is not consumed or captured',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createCapabilityScratch>>|undefined,blocker:any;
 try{
  scratch=await createCapabilityScratch(db.owner);const {q,schema}=scratch,ctx=tenantAWriter;
  await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
  const response={accepted:1,mappings:[{sourceId:'synthetic',destinationId:'00000000-0000-4000-8000-000000000001'}]},kind='bulk-import-v1:jobs',key='expires-while-waiting';
  const token=await issueTestCapability(db.owner,schema,ctx,kind,key,response);
  await db.owner.query(`UPDATE ${q}.capability SET expires_at=clock_timestamp()+interval '2 seconds' WHERE token_hash=sha256(decode($1,'hex'))`,[token]);
  blocker=await db.owner.connect();await blocker.query('BEGIN');
  await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  await blocker.query(`SELECT 1 FROM ${q}.scope WHERE tenant_id=$1 AND entity_id=$2 AND entity_kind='jobs' FOR UPDATE`,[ctx.tenantId,ctx.entityId]);
  const pid=(await db.pool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=withScope(db.pool,ctx,async c=>{await c.query("SET LOCAL statement_timeout='6s'");return c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb)`,[token,kind,key,JSON.stringify(response)]);}).then(()=>null,(error:unknown)=>error);
  let blocked=false;
  for(let i=0;i<40;i++){
   const state=await db.owner.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) AS waiting",[pid]);
   if(state.rows[0]?.waiting===true){blocked=true;break;}
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.ok(blocked,'capture must be waiting for the scope lock');
  await new Promise(resolve=>setTimeout(resolve,2200));
  await blocker.query('COMMIT');blocker.release();blocker=undefined;
  const error=await pending;assert.ok(error instanceof Error);assert.match(error.message,/capability denied/);
  const cap=await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[token]);assert.equal(cap.rows[0].used,false);
  await withScope(db.owner,ctx,async c=>{for(const table of ['receipt','marker','entry'])assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.${table} WHERE key=$1`,[key])).rows[0].n,0);});
 }finally{if(blocker){await blocker.query('ROLLBACK');blocker.release();}await scratch?.dispose();await db.close();}
});

test('a synthetic capability revoked while waiting for the scope lock cannot capture',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createCapabilityScratch>>|undefined,blocker:any;
 try{
  scratch=await createCapabilityScratch(db.owner);const {q,schema}=scratch,ctx=tenantAWriter;
  await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
  const response={accepted:1,mappings:[{sourceId:'synthetic',destinationId:'00000000-0000-4000-8000-000000000001'}]},kind='bulk-import-v1:jobs',key='revoked-while-waiting';
  const token=await issueTestCapability(db.owner,schema,ctx,kind,key,response);
  blocker=await db.owner.connect();await blocker.query('BEGIN');
  await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  await blocker.query(`SELECT 1 FROM ${q}.scope WHERE tenant_id=$1 AND entity_id=$2 AND entity_kind='jobs' FOR UPDATE`,[ctx.tenantId,ctx.entityId]);
  const pid=(await db.pool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=withScope(db.pool,ctx,async c=>{await c.query("SET LOCAL statement_timeout='6s'");return c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb)`,[token,kind,key,JSON.stringify(response)]);}).then(()=>null,(error:unknown)=>error);
  let blocked=false;
  for(let i=0;i<80;i++){
   const state=await db.owner.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) AS waiting",[pid]);
   if(state.rows[0]?.waiting===true){blocked=true;break;}
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.ok(blocked,'capture must be waiting for the scope lock');
  await db.owner.query(`UPDATE ${q}.capability SET revoked=true WHERE token_hash=sha256(decode($1,'hex'))`,[token]);
  await blocker.query('COMMIT');blocker.release();blocker=undefined;
  const error=await pending;assert.ok(error instanceof Error);assert.match(error.message,/capability denied/);
  const cap=await db.owner.query(`SELECT used,revoked FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[token]);assert.deepEqual(cap.rows[0],{used:false,revoked:true});
  await withScope(db.owner,ctx,async c=>{for(const table of ['receipt','marker','entry'])assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.${table} WHERE key=$1`,[key])).rows[0].n,0);});
 }finally{if(blocker){await blocker.query('ROLLBACK');blocker.release();}await scratch?.dispose();await db.close();}
});
