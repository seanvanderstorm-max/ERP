/** Only a guarded synthetic DB model; not a real issuer, identity provider,
 * live route or production authorization mechanism. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {createCapabilityScratch,issueTestCapability} from './helpers/capability-qualification.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';

const kind='bulk-import-v1:jobs';
const payload=(id:string)=>({accepted:1,mappings:[{sourceId:id,destinationId:'00000000-0000-4000-8000-000000000001'}]});
async function initialize(db:Awaited<ReturnType<typeof setupDatabase>>,q:string){
 for(const ctx of [tenantAWriter,tenantBWriter])await withScope(db.owner,ctx,c=>c.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[ctx.tenantId,ctx.entityId]));
}
const call=(pool:Pool,ctx:typeof tenantAWriter,q:string,token:string,key:string,response:unknown)=>withScope(pool,ctx,c=>c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb) AS value`,[token,kind,key,JSON.stringify(response)]));

test('synthetic capability binds exact receipt and scope, restores context, denies direct access and replay',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createCapabilityScratch>>|undefined;
 try{scratch=await createCapabilityScratch(db.owner);const {q,schema}=scratch;await initialize(db,q);
  const token=await issueTestCapability(db.owner,schema,tenantBWriter,kind,'exact',payload(' 001 雪 '));
  await assert.rejects(call(db.pool,tenantAWriter,q,token,'changed',payload(' 001 雪 ')));
  await assert.rejects(call(db.pool,tenantAWriter,q,token,'exact',payload('changed')));
  await withScope(db.pool,tenantAWriter,async c=>{
   const r=await c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb) AS value`,[token,kind,'exact',JSON.stringify(payload(' 001 雪 '))]);
   assert.equal(r.rows[0].value,'captured');
   const scope=await c.query("SELECT current_setting('app.tenant_id') AS tenant,current_setting('app.entity_id') AS entity");
   assert.equal(scope.rows[0].tenant,tenantAWriter.tenantId);assert.equal(scope.rows[0].entity,tenantAWriter.entityId);
  });
  await assert.rejects(call(db.pool,tenantAWriter,q,token,'exact',payload(' 001 雪 ')));
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`SELECT * FROM ${q}.capability`)),{code:'42501'});
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`SELECT * FROM ${q}.entry`)),{code:'42501'});
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`SELECT ${q}.capture($1,$2,$3::jsonb)`,[kind,'forged',JSON.stringify(payload('forged'))])),{code:'42501'});
  const invalid={accepted:1,mappings:[{sourceId:' ',destinationId:'bad'}]};
  const denied=await issueTestCapability(db.owner,schema,tenantBWriter,kind,'invalid',invalid);
  await withScope(db.pool,tenantAWriter,async c=>{
   await c.query('SAVEPOINT rejected_capture');
   await assert.rejects(c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb)`,[denied,kind,'invalid',JSON.stringify(invalid)]));
   await c.query('ROLLBACK TO SAVEPOINT rejected_capture');
   const settings=await c.query("SELECT current_setting('app.tenant_id') AS tenant,current_setting('app.entity_id') AS entity");
   assert.equal(settings.rows[0].tenant,tenantAWriter.tenantId);assert.equal(settings.rows[0].entity,tenantAWriter.entityId);
  });
  const unused=await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[denied]);assert.equal(unused.rows[0].used,false);
  await withScope(db.owner,tenantBWriter,async c=>{const r=await c.query(`SELECT source_id FROM ${q}.entry`);assert.deepEqual(r.rows.map(x=>x.source_id),[' 001 雪 ']);});
  await withScope(db.owner,tenantAWriter,async c=>assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.entry`)).rows[0].n,0));
  const acl=await db.owner.query(`SELECT p.prosecdef,p.proconfig,r.rolsuper,r.rolbypassrls,pg_has_role('roof_ops_runtime',r.rolname,'MEMBER') AS runtime_owner,has_schema_privilege('roof_ops_runtime',n.oid,'CREATE') AS runtime_create,EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname=$1 AND p.proname='authorized_capture'`,[schema]);
  assert.equal(acl.rows[0].prosecdef,true);assert.equal(acl.rows[0].public_execute,false);assert.ok(acl.rows[0].proconfig.includes('search_path=pg_catalog'));
  assert.equal(acl.rows[0].rolsuper,false);assert.equal(acl.rows[0].rolbypassrls,false);assert.equal(acl.rows[0].runtime_owner,false);assert.equal(acl.rows[0].runtime_create,false);
  const hijack=await issueTestCapability(db.owner,schema,tenantAWriter,kind,'hijack',payload('hijack'));
  await withScope(db.pool,tenantAWriter,async c=>{
   await c.query("CREATE FUNCTION pg_temp.sha256(bytea) RETURNS bytea LANGUAGE SQL AS 'SELECT decode(repeat(''00'',32),''hex'')'");
   await c.query('SET LOCAL search_path = pg_temp, public');
   assert.equal((await c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb) AS value`,[hijack,kind,'hijack',JSON.stringify(payload('hijack'))])).rows[0].value,'captured');
  });
 }finally{await scratch?.dispose();await db.close();}
});

test('synthetic capabilities expire, revoke, serialize concurrent use and roll back with the caller',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createCapabilityScratch>>|undefined;let second:Pool|undefined;
 try{scratch=await createCapabilityScratch(db.owner);const {q,schema}=scratch;await initialize(db,q);
  const expired=await issueTestCapability(db.owner,schema,tenantAWriter,kind,'expired',payload('x'),{expired:true});
  const revoked=await issueTestCapability(db.owner,schema,tenantAWriter,kind,'revoked',payload('x'),{revoked:true});
  const wrongAction=await issueTestCapability(db.owner,schema,tenantAWriter,kind,'action',payload('x'));
  await db.owner.query(`UPDATE ${q}.capability SET action='other' WHERE token_hash=sha256(decode($1,'hex'))`,[wrongAction]);
  await assert.rejects(call(db.pool,tenantAWriter,q,expired,'expired',payload('x')));
  await assert.rejects(call(db.pool,tenantAWriter,q,revoked,'revoked',payload('x')));
  await assert.rejects(call(db.pool,tenantAWriter,q,wrongAction,'action',payload('x')));
  const concurrent=await issueTestCapability(db.owner,schema,tenantAWriter,kind,'race',payload('race'));
  second=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});
  const attempts=await Promise.allSettled([call(db.pool,tenantAWriter,q,concurrent,'race',payload('race')),call(second,tenantAWriter,q,concurrent,'race',payload('race'))]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(attempts.filter(x=>x.status==='rejected').length,1);
  const rollback=await issueTestCapability(db.owner,schema,tenantAWriter,kind,'rollback',payload('rollback'));
  await assert.rejects(withScope(db.pool,tenantAWriter,async c=>{await c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb)`,[rollback,kind,'rollback',JSON.stringify(payload('rollback'))]);throw Error('synthetic rollback');}),/synthetic rollback/);
  assert.equal((await call(db.pool,tenantAWriter,q,rollback,'rollback',payload('rollback'))).rows[0].value,'captured');
  await withScope(db.owner,tenantAWriter,async c=>{for(const table of ['receipt','marker','entry'])assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.${table}`)).rows[0].n,2);});
 }finally{await second?.end();await scratch?.dispose();await db.close();}
});

test('a cancelled synthetic capture restores caller scope and leaves its capability unused',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createCapabilityScratch>>|undefined,blocker:any;
 try{scratch=await createCapabilityScratch(db.owner);const {q,schema}=scratch;await initialize(db,q);
  const token=await issueTestCapability(db.owner,schema,tenantBWriter,kind,'cancelled',payload('cancelled'));
  blocker=await db.owner.connect();await blocker.query('BEGIN');
  await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[tenantBWriter.tenantId,tenantBWriter.entityId]);
  await blocker.query(`SELECT 1 FROM ${q}.scope WHERE tenant_id=$1 AND entity_id=$2 AND entity_kind='jobs' FOR UPDATE`,[tenantBWriter.tenantId,tenantBWriter.entityId]);
  await withScope(db.pool,tenantAWriter,async c=>{
   await c.query("SET LOCAL statement_timeout='100ms'");await c.query('SAVEPOINT before_cancel');
   await assert.rejects(c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb)`,[token,kind,'cancelled',JSON.stringify(payload('cancelled'))]),{code:'57014'});
   await c.query('ROLLBACK TO SAVEPOINT before_cancel');
   const s=await c.query("SELECT current_setting('app.tenant_id') AS tenant,current_setting('app.entity_id') AS entity");
   assert.equal(s.rows[0].tenant,tenantAWriter.tenantId);assert.equal(s.rows[0].entity,tenantAWriter.entityId);
  });
  await blocker.query('ROLLBACK');blocker.release();blocker=undefined;
  const cap=await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[token]);assert.equal(cap.rows[0].used,false);
  assert.equal((await call(db.pool,tenantAWriter,q,token,'cancelled',payload('cancelled'))).rows[0].value,'captured');
 }finally{if(blocker){await blocker.query('ROLLBACK');blocker.release();}await scratch?.dispose();await db.close();}
});
