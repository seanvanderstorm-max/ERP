/** Synthetic-only qualification: scratch tables and writer, not a migration,
 * production capture hook, backfill, or authorization to use indexed reads. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {parseReceiptMappings,receiptSourceDigest} from '../src/bulk-import/receipt-projection.js';

async function guard(pool:Pool){
 const cfg=databaseEnvironment();
 if(!cfg.testDatabase||cfg.testName!=='roof_phase2a_test')throw Error('Synthetic database required');
 const r=await pool.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()");
 if(r.rows[0]?.name!==cfg.testName||r.rows[0]?.marker!==cfg.testMarker)throw Error('Synthetic database marker missing');
}
async function scratch(pool:Pool){
 await guard(pool);const name='p7x_synthetic_'+randomBytes(8).toString('hex'),q=`"${name}"`;
 await pool.query(`CREATE SCHEMA ${q}`);
 try{
  await guard(pool);
  await pool.query(`CREATE TABLE ${q}.scope(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,kind text NOT NULL,active boolean NOT NULL DEFAULT false,PRIMARY KEY(tenant_id,entity_id,kind));
  CREATE TABLE ${q}.receipt(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,kind text NOT NULL,key text NOT NULL,response jsonb NOT NULL,PRIMARY KEY(tenant_id,entity_id,subject,kind,key));
  CREATE TABLE ${q}.marker(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,kind text NOT NULL,key text NOT NULL,mapping_count int NOT NULL CHECK(mapping_count>=0),PRIMARY KEY(tenant_id,entity_id,subject,kind,key),FOREIGN KEY(tenant_id,entity_id,subject,kind,key) REFERENCES ${q}.receipt(tenant_id,entity_id,subject,kind,key));
  CREATE TABLE ${q}.entry(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,kind text NOT NULL,key text NOT NULL,ordinal int NOT NULL CHECK(ordinal>=0),source_id text NOT NULL,source_digest text NOT NULL,destination_id uuid NOT NULL,PRIMARY KEY(tenant_id,entity_id,subject,kind,key,ordinal),FOREIGN KEY(tenant_id,entity_id,subject,kind,key) REFERENCES ${q}.marker(tenant_id,entity_id,subject,kind,key));
  CREATE INDEX source_lookup ON ${q}.entry(tenant_id,entity_id,source_digest);
  REVOKE ALL ON SCHEMA ${q} FROM PUBLIC; GRANT USAGE ON SCHEMA ${q} TO roof_ops_runtime;
  REVOKE ALL ON ALL TABLES IN SCHEMA ${q} FROM PUBLIC;
  GRANT SELECT ON ${q}.scope TO roof_ops_runtime; GRANT SELECT,INSERT ON ${q}.receipt,${q}.marker,${q}.entry TO roof_ops_runtime;
  DO $rls$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['scope','receipt','marker','entry'] LOOP
   EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY','${name}',tab);
   EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY','${name}',tab);
   EXECUTE format('CREATE POLICY scope ON %I.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)','${name}',tab);
  END LOOP; END $rls$;`);
 }catch(e){await guard(pool);await pool.query(`DROP SCHEMA ${q} CASCADE`);throw e;}
 return {q,dispose:async()=>{await guard(pool);await pool.query(`DROP SCHEMA ${q} CASCADE`);}};
}
const source=(id:string)=>({accepted:1,mappings:[{sourceId:id,destinationId:'00000000-0000-4000-8000-000000000001'}]});
const subject='__roofus_bulk_import_v1__',receiptKind='bulk-import-v1:jobs';
const barrier=(tenant:string,entity:string)=>JSON.stringify(['p7x-synthetic',tenant,entity,'jobs']);
async function activate(pool:Pool,q:string,ctx:typeof tenantAWriter){
 await withScope(pool,ctx,async c=>{await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[barrier(ctx.tenantId,ctx.entityId)]);await c.query(`UPDATE ${q}.scope SET active=true WHERE tenant_id=$1 AND entity_id=$2 AND kind='jobs'`,[ctx.tenantId,ctx.entityId]);});
}
async function scopedTx<T>(pool:Pool,ctx:typeof tenantAWriter,fn:(c:PoolClient)=>Promise<T>){return withScope(pool,ctx,fn);}
async function capture(pool:Pool,q:string,ctx:typeof tenantAWriter,key:string,response:unknown,fail=false){
 return scopedTx(pool,ctx,async c=>{
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[barrier(ctx.tenantId,ctx.entityId)]);
  const state=await c.query(`SELECT active FROM ${q}.scope WHERE tenant_id=$1 AND entity_id=$2 AND kind='jobs'`,[ctx.tenantId,ctx.entityId]);
  if(!state.rows[0]?.active)throw Error('Capture inactive');
  const args=[ctx.tenantId,ctx.entityId,subject,receiptKind,key];
  const maps=parseReceiptMappings('jobs',receiptKind,response);
  const old=await c.query(`SELECT response FROM ${q}.receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5`,args);
  if(old.rowCount){
   const eq=await c.query('SELECT $1::jsonb=$2::jsonb AS eq',[JSON.stringify(old.rows[0].response),JSON.stringify(response)]);if(!eq.rows[0].eq)throw Error('Conflicting replay');
   const marker=await c.query(`SELECT mapping_count FROM ${q}.marker WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5`,args);
   const entries=await c.query(`SELECT ordinal,source_id,source_digest,destination_id::text FROM ${q}.entry WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5 ORDER BY ordinal`,args);
   if(marker.rows[0]?.mapping_count!==maps.length||entries.rows.length!==maps.length||entries.rows.some((x,i)=>x.ordinal!==i||x.source_id!==maps[i]!.sourceId||x.source_digest!==receiptSourceDigest(maps[i]!.sourceId)||x.destination_id!==maps[i]!.destinationId.toLowerCase()))throw Error('Incomplete projection');
   return 'replayed';
  }
  await c.query(`INSERT INTO ${q}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[...args,JSON.stringify(response)]);
  await c.query(`INSERT INTO ${q}.marker VALUES($1,$2,$3,$4,$5,$6)`,[...args,maps.length]);
  for(const [i,m] of maps.entries())await c.query(`INSERT INTO ${q}.entry VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::uuid)`,[...args,i,m.sourceId,receiptSourceDigest(m.sourceId),m.destinationId]);
  if(fail)throw Error('Injected rollback');return 'captured';
 });
}

test('synthetic production-shaped RLS capture is scoped, atomic and append-only',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof scratch>>|undefined;
 try{s=await scratch(db.owner);const q=s.q;
  for(const c of [tenantAWriter,tenantBWriter])await withScope(db.owner,c,tx=>tx.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',false)`,[c.tenantId,c.entityId]));
  await assert.rejects(capture(db.pool,q,tenantAWriter,'before',source('before')),/inactive/);
  await activate(db.owner,q,tenantAWriter);await activate(db.owner,q,tenantBWriter);
  assert.equal(await capture(db.pool,q,tenantAWriter,'a',source(' 001 ')),'captured');
  assert.equal(await capture(db.pool,q,tenantAWriter,'a',source(' 001 ')),'replayed');
  await assert.rejects(capture(db.pool,q,tenantAWriter,'a',source('changed')),/Conflicting replay/);
  await assert.rejects(capture(db.pool,q,tenantAWriter,'rollback',source('rollback'),true),/Injected rollback/);
  await assert.rejects(capture(db.pool,q,tenantAWriter,'invalid',{accepted:1,mappings:[{sourceId:'',destinationId:'bad'}]}));
  await capture(db.pool,q,tenantBWriter,'b',source('b'));
  await scopedTx(db.pool,tenantAWriter,async c=>{
   const r=await c.query(`SELECT source_id FROM ${q}.entry ORDER BY source_id`);assert.deepEqual(r.rows.map(x=>x.source_id),[' 001 ']);
   assert.equal((await c.query(`SELECT count(*)::int n FROM ${q}.receipt`)).rows[0].n,1);
  });
  await assert.rejects(scopedTx(db.pool,tenantAWriter,c=>c.query(`DELETE FROM ${q}.entry`)),{code:'42501'});
  await assert.rejects(scopedTx(db.pool,tenantAWriter,c=>c.query(`INSERT INTO ${q}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[tenantBWriter.tenantId,tenantBWriter.entityId,subject,receiptKind,'spoof','{}'])),{code:'42501'});
  await assert.rejects(scopedTx(db.pool,tenantAWriter,c=>c.query(`UPDATE ${q}.scope SET active=false`)),{code:'42501'});
  await scopedTx(db.pool,tenantBWriter,async c=>assert.deepEqual((await c.query(`SELECT source_id FROM ${q}.entry`)).rows.map(x=>x.source_id),['b']));
 }finally{await s?.dispose();await db.close();}
});

test('synthetic activation waits for an in-flight writer using the same scope barrier',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof scratch>>|undefined,writer:PoolClient|undefined;
 try{s=await scratch(db.owner);const q=s.q,c=tenantAWriter;
  await withScope(db.owner,c,tx=>tx.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',false)`,[c.tenantId,c.entityId]));
  writer=await db.pool.connect();await writer.query('BEGIN');await writer.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[c.tenantId,c.entityId]);
  await writer.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[barrier(c.tenantId,c.entityId)]);
  await writer.query(`INSERT INTO ${q}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[c.tenantId,c.entityId,subject,receiptKind,'historical',JSON.stringify(source('old'))]);
  let activated=false;const pending=activate(db.owner,q,c).then(()=>{activated=true;});
  await new Promise(resolve=>setTimeout(resolve,100));assert.equal(activated,false);
  await writer.query('COMMIT');writer.release();writer=undefined;await pending;
  await assert.rejects(capture(db.pool,q,c,'historical',source('old')),/Incomplete projection/);
  await capture(db.pool,q,c,'new',source('new'));
  await scopedTx(db.pool,c,async tx=>{assert.equal((await tx.query(`SELECT count(*)::int n FROM ${q}.receipt`)).rows[0].n,2);assert.equal((await tx.query(`SELECT count(*)::int n FROM ${q}.marker`)).rows[0].n,1);});
 }finally{if(writer){await writer.query('ROLLBACK');writer.release();}await s?.dispose();await db.close();}
});

test('unresolved security gate: scoped runtime can bypass the synthetic capture helper',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof scratch>>|undefined;
 try{s=await scratch(db.owner);const q=s.q,c=tenantAWriter;
  await withScope(db.owner,c,tx=>tx.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',false)`,[c.tenantId,c.entityId]));await activate(db.owner,q,c);
  await scopedTx(db.pool,c,async tx=>{
   const args=[c.tenantId,c.entityId,subject,receiptKind,'bypass'];
   await tx.query(`INSERT INTO ${q}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[...args,JSON.stringify(source('actual'))]);
   await tx.query(`INSERT INTO ${q}.marker VALUES($1,$2,$3,$4,$5,$6)`,[...args,1]);
   await tx.query(`INSERT INTO ${q}.entry VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::uuid)`,[...args,0,'forged',receiptSourceDigest('forged'),'00000000-0000-4000-8000-000000000001']);
  });
  await scopedTx(db.pool,c,async tx=>assert.equal((await tx.query(`SELECT source_id FROM ${q}.entry WHERE key='bypass'`)).rows[0].source_id,'forged'));
  await assert.rejects(capture(db.pool,q,c,'bypass',source('actual')),/Incomplete projection/);
  // This intentionally demonstrates a gap. The prototype is not a protected
  // capture boundary, and must never enable indexed production reads.
 }finally{await s?.dispose();await db.close();}
});
