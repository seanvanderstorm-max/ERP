/** Synthetic qualification only. This is not an application capture route. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {createCaptureScratch} from './helpers/capture-qualification.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

const kind='bulk-import-v1:jobs';
const dest='00000000-0000-4000-8000-000000000001';
const payload=(sourceId:string)=>({accepted:1,mappings:[{sourceId,destinationId:dest}]});
async function ready(db:any,s:any,ctx:any){
 await withScope(db.owner,ctx,async c=>c.query(`INSERT INTO ${s.q}.scope(tenant_id,entity_id,entity_kind,active) VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
}
async function call(db:any,s:any,ctx:any,key:string,response:unknown){
 return withScope(db.pool,ctx,async c=>c.query(`SELECT ${s.q}.capture($1,$2,$3::jsonb)`,[kind,key,JSON.stringify(response)]));
}

test('synthetic capture denies direct projection writes and PUBLIC execute',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{s=await createCaptureScratch(db.owner);const q=s.q;await ready(db,s,tenantAWriter);
  const acl=await db.owner.query(`SELECT p.prosecdef,p.proconfig,r.rolsuper,r.rolbypassrls,
   pg_has_role('roof_ops_runtime',p.proowner,'MEMBER') AS runtime_is_owner_member,
   has_schema_privilege('roof_ops_runtime',n.oid,'CREATE') AS runtime_can_create,
   EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) AS a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname=$1 AND p.proname='capture'`,[s.schema]);
  assert.equal(acl.rowCount,1);assert.equal(acl.rows[0].prosecdef,true);assert.equal(acl.rows[0].public_execute,false);
  assert.equal(acl.rows[0].rolsuper,false);assert.equal(acl.rows[0].rolbypassrls,false);
  assert.equal(acl.rows[0].runtime_is_owner_member,false);assert.equal(acl.rows[0].runtime_can_create,false);
  assert.ok((acl.rows[0].proconfig as string[]).some((v:string)=>v==='search_path=pg_catalog'));
  const t=tenantAWriter;const args=[t.tenantId,t.entityId,'__roofus_bulk_import_v1__',kind,'forged'];
  for(const [table,sql,params] of [
   ['receipt',`INSERT INTO ${q}.receipt(tenant_id,entity_id,subject,kind,key,response) VALUES($1,$2,$3,$4,$5,'{}'::jsonb)`,args],
   ['marker',`INSERT INTO ${q}.marker(tenant_id,entity_id,subject,kind,key,mapping_count) VALUES($1,$2,$3,$4,$5,0)`,args],
   ['entry',`INSERT INTO ${q}.entry(tenant_id,entity_id,subject,kind,key,ordinal,source_id,source_digest,destination_id) VALUES($1,$2,$3,$4,$5,0,'fake',repeat('0',64),$6::uuid)`,[...args,dest]],
  ] as const){await assert.rejects(withScope(db.pool,t,async c=>c.query(sql,params as any)),{code:'42501'},`${table} direct INSERT denied`);}
  for(const table of ['receipt','marker','entry']){
   await assert.rejects(withScope(db.pool,t,c=>c.query(`UPDATE ${q}.`+table+' SET key=key')),{code:'42501'},`${table} direct UPDATE denied`);
   await assert.rejects(withScope(db.pool,t,c=>c.query(`DELETE FROM ${q}.`+table)),{code:'42501'},`${table} direct DELETE denied`);
  }
  await call(db,s,t,'valid',payload(' 001 '));
 }finally{await s?.dispose();await db.close();}
});

test('synthetic function uses only its scoped settings; settings are not authenticated tenant identity',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{s=await createCaptureScratch(db.owner);await ready(db,s,tenantAWriter);await ready(db,s,tenantBWriter);
  await call(db,s,tenantBWriter,'b',payload('other-tenant'));
  const first=await withScope(db.pool,tenantAWriter,c=>c.query(`SELECT source_id FROM ${s!.q}.entry`));
  assert.deepEqual(first.rows,[]);
  // The runtime DB role can set app.*; this is an explicit trust-boundary
  // demonstration, not proof of tenant authentication by PostgreSQL.
  const spoof=await withScope(db.pool,tenantAWriter,async c=>{
   await c.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[tenantBWriter.tenantId,tenantBWriter.entityId]);
   return c.query(`SELECT source_id FROM ${s!.q}.entry`);
  });
  assert.deepEqual(spoof.rows.map((r:any)=>r.source_id),['other-tenant']);
 }finally{await s?.dispose();await db.close();}
});

test('synthetic capture couples a receipt and projection but does not authenticate their origin',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{s=await createCaptureScratch(db.owner);await ready(db,s,tenantAWriter);
  // The DB role is allowed to invoke this experiment with an invented but
  // well-formed payload. Coupling alone does not prove a provider origin,
  // authorization to import, or a corresponding business record.
  await call(db,s,tenantAWriter,'invented-key',payload('invented-source'));
  await withScope(db.pool,tenantAWriter,async c=>{
   const projected=await c.query(`SELECT source_id,destination_id::text FROM ${s!.q}.entry WHERE key=$1`,['invented-key']);
   assert.deepEqual(projected.rows,[{source_id:'invented-source',destination_id:dest}]);
   const job=await c.query('SELECT id FROM roof_ops.job WHERE id=$1',[dest]);assert.equal(job.rowCount,0);
  });
 }finally{await s?.dispose();await db.close();}
});

test('invalid receipts leave no synthetic receipt, marker or entries',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{s=await createCaptureScratch(db.owner);await ready(db,s,tenantAWriter);
  const bad:unknown[]=[null,{}, {accepted:0}, {accepted:101}, {accepted:1,mappings:[]},
   {accepted:1,mappings:[{sourceId:'\u00a0\u2003',destinationId:dest}]},
   {accepted:1,mappings:[{sourceId:'😀'.repeat(256)+'x',destinationId:dest}]},
   {accepted:2,mappings:[{sourceId:'same',destinationId:dest},{sourceId:'same',destinationId:'00000000-0000-4000-8000-000000000002'}]},
   {accepted:2,mappings:[{sourceId:'one',destinationId:'abcdefab-cdef-4abc-8def-abcdefabcdef'},{sourceId:'two',destinationId:'ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF'}]},
   {accepted:1,mappings:[{sourceId:'valid',destinationId:'not-a-uuid'}]},
  ];
  for(let i=0;i<bad.length;i++)await assert.rejects(call(db,s,tenantAWriter,`bad-${i}`,bad[i]));
  await withScope(db.pool,tenantAWriter,async c=>{
   for(const table of ['receipt','marker','entry']){
    const r=await c.query(`SELECT count(*)::int AS n FROM ${s!.q}.`+table);
    assert.equal(r.rows[0].n,0,`${table} must remain empty after invalid calls`);
   }
  });
  // Astral characters consume two JavaScript UTF-16 units each; exactly 512
  // units is valid, while the 513-unit case above must be rejected.
  await call(db,s,tenantAWriter,'astral-limit',payload('😀'.repeat(256)));
 }finally{await s?.dispose();await db.close();}
});

test('temporary search path cannot hijack the synthetic capture digest',async()=>{
 const db=await setupDatabase();let s:Awaited<ReturnType<typeof createCaptureScratch>>|undefined;
 try{s=await createCaptureScratch(db.owner);await ready(db,s,tenantAWriter);const expected=createHash('sha256').update('digest-check','utf8').digest('hex');
  await withScope(db.pool,tenantAWriter,async c=>{
   await c.query('CREATE TEMP TABLE p7y_search_path_probe(n int) ON COMMIT DROP');
   await c.query("CREATE FUNCTION pg_temp.sha256(bytea) RETURNS bytea LANGUAGE SQL AS 'SELECT decode(repeat(''00'',32),''hex'')'");
   await c.query('SET LOCAL search_path = pg_temp, public');
   await c.query(`SELECT ${s!.q}.capture($1,$2,$3::jsonb)`,[kind,'path-test',JSON.stringify(payload('digest-check'))]);
   const r=await c.query(`SELECT source_digest FROM ${s!.q}.entry WHERE key=$1`,['path-test']);assert.equal(r.rows[0].source_digest,expected);
  });
 }finally{await s?.dispose();await db.close();}
});
