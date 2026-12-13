import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {createHash} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {databaseEnvironment} from '../src/config.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord} from '../src/commands/receipt.js';
import {uploadDocument,rescanDocument,downloadDocument} from '../src/documents/service.js';
import {documentManifest} from '../src/documents/manifest.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {inspectionFixture} from './helpers/inspection-fixture.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1kAAAAASUVORK5CYII=','base64');
const clean={name:'test-scanner',async scan(){return 'clean' as const;}}, rejected={name:'test-scanner',async scan(){return 'rejected' as const;}},outage={name:'test-scanner',async scan(){throw Error('offline');}};
async function fixture(db:any){
 const grants=[...operatingGrants],branchIds=[branchAId,branchA2Id],m=await provisionMembership(db.owner,{issuer:'https://test.invalid',subject:'rescan-test',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds,grants,operator:'test',reason:'Rescan test'});
 const ctx={...tenantAWriter,subject:m.id,grants,branchIds},customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'rescan-customer',payload:{displayName:'Rescan test customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'rescan-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'rescan-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'SCAN1',name:'Rescan job'}})).result.record;
 const first=(await uploadDocument(db.pool,ctx,{jobId:job.id,key:'quarantine',filename:'roof.png',mediaType:'image/png',bytes:png})).result;
 return {ctx,job,first};
}
const scan=(db:any,f:any,key:string,opts:any={})=>rescanDocument(db.pool,f.ctx,f.job.id,f.first.document.id,f.first.version.id,1,key,opts);
test('rescan preserves the source, appends a verified version, audits and replays without scanner',async()=>{
 const db=await setupDatabase();try{const f=await fixture(db),before=await documentManifest(db.pool,f.ctx);
  await assert.rejects(scan(db,f,'missing'),{code:'DOCUMENT_SCANNER_UNAVAILABLE'});await assert.rejects(scan(db,f,'offline',{scanner:outage}),{code:'DOCUMENT_SCANNER_UNAVAILABLE'});
  assert.deepEqual(await documentManifest(db.pool,f.ctx),before);
  const saved=await scan(db,f,'accepted',{scanner:clean});assert.equal(saved.result.version.scanState,'clean');assert.equal(saved.result.version.number,2);assert.equal(saved.result.sourceVersionId,f.first.version.id);assert.equal(saved.result.version.sha256,createHash('sha256').update(png).digest('hex'));
  assert.deepEqual((await scan(db,f,'accepted')).result,saved.result);assert.equal((await scan(db,f,'accepted')).replayed,true);assert.deepEqual((await downloadDocument(db.pool,f.ctx,f.job.id,f.first.document.id,saved.result.version.id)).bytes,png);
  const rows=await withScope(db.pool,f.ctx,c=>c.query('SELECT scan_state FROM roof_ops.document_version WHERE id=$1',[f.first.version.id]));assert.equal(rows.rows[0].scan_state,'quarantined');
  const manifest=await documentManifest(db.pool,f.ctx);assert.equal(manifest.versions,2);
  const proof=await withScope(db.owner,f.ctx,c=>c.query('SELECT result_version_id FROM roof_ops.document_rescan'));await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.document_rescan SET request_id='tampered' WHERE result_version_id=$1",[proof.rows[0].result_version_id]));
  await assert.rejects(scan(db,f,'accepted'),{code:'CONTENT_INTEGRITY'});await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.document_rescan SET request_id=$2 WHERE result_version_id=$1',[proof.rows[0].result_version_id,f.ctx.requestId]));
  await assert.rejects(rescanDocument(db.pool,f.ctx,f.job.id,f.first.document.id,f.first.version.id,2,'again',{scanner:clean}),{code:'DOCUMENT_RESCAN_INELIGIBLE'});
  let rescanned=false;const changedScanner={name:'test-scanner',async scan(){rescanned=true;return 'rejected' as const;}};
  assert.deepEqual((await scan(db,f,'accepted',{scanner:changedScanner})).result,saved.result);assert.equal(rescanned,false);
  await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.job SET state='archived' WHERE id=$1",[f.job.id]));assert.deepEqual((await scan(db,f,'accepted')).result,saved.result);
  await assert.rejects(rescanDocument(db.pool,f.ctx,f.job.id,f.first.document.id,f.first.version.id,2,'archived-new',{scanner:clean}),{code:'JOB_ARCHIVED'});
 }finally{await db.close();}
});
test('revocation and branch deactivation are fenced before rescan',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1}),blocker=await db.owner.connect();let locked=false;
 try{
  const f=await fixture(db),pid=(await parallel.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  async function waitForLock(){const until=Date.now()+12000;while(Date.now()<until){if((await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting)return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected lock wait');}
  await blocker.query('BEGIN');locked=true;await blocker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'documents:upload') WHERE id=$1",[f.ctx.subject]);
  const revoke=rescanDocument(parallel,f.ctx,f.job.id,f.first.document.id,f.first.version.id,1,'revocation-race',{scanner:clean}).then(value=>({value}),(error:any)=>({error}));await waitForLock();await blocker.query('COMMIT');locked=false;assert.equal((await revoke as any).error.code,'FORBIDDEN');
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'documents:upload') WHERE id=$1",[f.ctx.subject]);
  await blocker.query('BEGIN');locked=true;await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);await blocker.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]);
  const disable=rescanDocument(parallel,f.ctx,f.job.id,f.first.document.id,f.first.version.id,1,'branch-race',{scanner:clean}).then(value=>({value}),(error:any)=>({error}));await waitForLock();await blocker.query('COMMIT');locked=false;assert.equal((await disable as any).error.code,'NOT_FOUND');
  await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));
  const versions=await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.document_version WHERE document_id=$1',[f.first.document.id]));assert.equal(versions.rows[0].n,1);
 }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await parallel.end();await db.close();}
});
test('detection is retained, corrupted bytes and revoked access prevent rescans',async()=>{
 const db=await setupDatabase();try{const f=await fixture(db);
  await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.document_content SET bytes=$2 WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)',[f.first.version.id,Buffer.from('bad')]));
  await assert.rejects(scan(db,f,'corrupt',{scanner:clean}),{code:'CONTENT_INTEGRITY'});
  await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.document_content SET bytes=$2 WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)',[f.first.version.id,png]));
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'documents:upload') WHERE id=$1",[f.ctx.subject]);await assert.rejects(scan(db,f,'revoked',{scanner:clean}),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'documents:upload') WHERE id=$1",[f.ctx.subject]);
  const r=await scan(db,f,'infected',{scanner:rejected});assert.equal(r.result.version.scanState,'rejected');await assert.rejects(downloadDocument(db.pool,f.ctx,f.job.id,r.result.document.id,r.result.version.id),{code:'DOCUMENT_QUARANTINED'});
  await assert.rejects(rescanDocument(db.pool,f.ctx,f.job.id,r.result.document.id,r.result.version.id,2,'retry-rejected',{scanner:clean}),{code:'DOCUMENT_RESCAN_INELIGIBLE'});
 }finally{await db.close();}
});
test('concurrent rescans append only one version and recovery validates provenance',async()=>{
 const db=await setupDatabase(),workers=new Pool({connectionString:databaseEnvironment().databaseUrl,max:3});try{const f=await fixture(db),results=await Promise.allSettled(['one','two'].map(key=>rescanDocument(workers,f.ctx,f.job.id,f.first.document.id,f.first.version.id,1,key,{scanner:clean})));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&(x as PromiseRejectedResult).reason.code==='REVISION_CONFLICT').length,1);
  const request:any={kind:'jobs',key:'rescan-restore-job',payload:{branchId:branchAId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'RESTORE-SCAN',name:'Rescan restore'}};
  await createRecord(db.pool,f.ctx,request);const restored:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.ctx,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(restored.documentsMatch,true);
  const p=await withScope(db.owner,f.ctx,c=>c.query('SELECT result_version_id FROM roof_ops.document_rescan'));await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.document_rescan SET request_id=$2 WHERE result_version_id=$1',[p.rows[0].result_version_id,'tampered']));await assert.rejects(documentManifest(db.pool,f.ctx),{code:'CONTENT_INTEGRITY'});
 }finally{await workers.end();await db.close();}
});
test('HTTP route requires empty body, current revision and idempotency key',async()=>{
 const db=await setupDatabase();let app:any;try{const f=await fixture(db);app=createApp({pool:db.pool,authenticate:async()=>f.ctx,documents:{scanner:clean}});
  const url=`/v1/jobs/${f.job.id}/documents/${f.first.document.id}/versions/${f.first.version.id}/rescan`,headers={'idempotency-key':'http-rescan','if-match':'1'};
  assert.equal((await app.inject({method:'POST',url,headers,payload:{extra:'bad'}})).statusCode,400);
  assert.equal((await app.inject({method:'POST',url,headers:{'idempotency-key':'http-rescan'},payload:{}})).statusCode,400);
  const result=await app.inject({method:'POST',url,headers,payload:{}});assert.equal(result.statusCode,201);assert.equal(result.json().version.scanState,'clean');
  const replay=await app.inject({method:'POST',url,headers,payload:{}});assert.equal(replay.statusCode,200);assert.deepEqual(replay.json(),result.json());
 }finally{await app?.close();await db.close();}
});
test('inspection documents rescan only with inspection update access and replay after closure',async()=>{
 const db=await setupDatabase();let app:any;try{
  const f=await inspectionFixture(db),ctx={...f.ctx,subject:f.member.id};
  const initial=(await uploadDocument(db.pool,ctx,{inspectionId:f.inspection.id,key:'inspection-upload',filename:'roof.png',mediaType:'image/png',bytes:png})).result;
  app=createApp({pool:db.pool,authenticate:async()=>ctx,documents:{scanner:clean}});
  const url=`/v1/inspections/${f.inspection.id}/documents/${initial.document.id}/versions/${initial.version.id}/rescan`,headers={'idempotency-key':'inspection-rescan','if-match':'1'};
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'inspections:update') WHERE id=$1",[ctx.subject]);assert.equal((await app.inject({method:'POST',url,headers,payload:{}})).statusCode,403);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'inspections:update') WHERE id=$1",[ctx.subject]);
  const saved=await app.inject({method:'POST',url,headers,payload:{}});assert.equal(saved.statusCode,201);assert.equal(saved.json().version.scanState,'clean');
  await withScope(db.owner,ctx,c=>c.query("UPDATE roof_ops.inspection SET state='cancelled' WHERE id=$1",[f.inspection.id]));
  assert.equal((await app.inject({method:'POST',url,headers,payload:{}})).statusCode,200);
  assert.equal((await app.inject({method:'POST',url,headers:{...headers,'idempotency-key':'closed-new','if-match':'2'},payload:{}})).statusCode,409);
 }finally{await app?.close();await db.close();}
});
test('rescan provenance enforces forced RLS and append-only runtime permissions; readiness fails closed',async()=>{
 const db=await setupDatabase();let app:any;try{
  const f=await fixture(db);await scan(db,f,'rls-record',{scanner:clean});
  const role=(await db.pool.query(`SELECT r.rolsuper,r.rolbypassrls,c.relrowsecurity,c.relforcerowsecurity,c.relowner<>r.oid AS not_owner,
    has_table_privilege(current_user,'roof_ops.document_rescan','UPDATE') AS can_update,
    has_table_privilege(current_user,'roof_ops.document_rescan','DELETE') AS can_delete
    FROM pg_roles r JOIN pg_class c ON c.relname='document_rescan' JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='roof_ops' WHERE r.rolname=current_user`)).rows[0];
  assert.equal(role.rolsuper,false);assert.equal(role.rolbypassrls,false);assert.equal(role.relrowsecurity,true);assert.equal(role.relforcerowsecurity,true);assert.equal(role.not_owner,true);assert.equal(role.can_update,false);assert.equal(role.can_delete,false);
  assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.document_rescan'))).rows[0].n,1);
  assert.equal((await withScope(db.pool,tenantBWriter,c=>c.query('SELECT count(*)::int n FROM roof_ops.document_rescan'))).rows[0].n,0);
  app=createApp({pool:db.pool,authenticate:async()=>f.ctx});assert.equal((await app.inject('/ready')).statusCode,200);
  await db.owner.query('ALTER TABLE roof_ops.document_rescan DISABLE ROW LEVEL SECURITY');
  try{assert.equal((await app.inject('/ready')).statusCode,503);}finally{await db.owner.query('ALTER TABLE roof_ops.document_rescan ENABLE ROW LEVEL SECURITY');await db.owner.query('ALTER TABLE roof_ops.document_rescan FORCE ROW LEVEL SECURITY');}
  assert.equal((await app.inject('/ready')).statusCode,200);
 }finally{await app?.close();await db.close();}
});
