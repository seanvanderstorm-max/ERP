import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {Pool} from 'pg';
import {tenantAWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {uploadDocument} from '../src/documents/service.js';
import {receiptPng} from './helpers/material-receipt-fixture.js';
import {withScope} from '../src/db/scope.js';
import {jobIdentityCommand as command,jobIdentityRead as read} from '../src/job-identity/service.js';
import {jobIdentityManifest,scopedJobIdentityManifest} from '../src/job-identity/manifest.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {databaseEnvironment} from '../src/config.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {createApp} from '../src/http/app.js';

async function fixture(db:any){
 const branches=[branchAId,branchA2Id],grants=[...operatingGrants];
 async function member(subject:string,allowed=grants){const m=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:branches,grants:allowed,operator:'synthetic-test',reason:'Isolated identity request fixture'});return {...tenantAWriter,subject:m.id,branchIds:branches,grants:allowed};}
 const writer=await member('identity-request-writer'),reviewer=await member('identity-request-reviewer',grants.filter(g=>g!=='jobs:update'));
 const customer=(await createRecord(db.pool,writer,{kind:'customers',key:'request-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,writer,{kind:'properties',key:'request-property',payload:{customerId:customer.id,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,writer,{kind:'jobs',key:'request-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'REQUEST-TEST',name:'Synthetic request job'}})).result.record;
 const input={jobId:job.id,jobRevision:job.revision,target:{branchId:branchA2Id,customerId:customer.id,propertyId:property.id},reason:'Request a reviewed correction; no transfer'};
 return {writer,reviewer,job,input};
}

test('identity proposal has independently reviewed immutable decisions and never changes the job',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),before=(await withScope(db.pool,f.writer,c=>c.query('SELECT * FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows;
  const first=await command(db.pool,f.writer,'create',f.input,'create'),r=first.result.record;
  assert.equal(r.state,'draft');assert.equal(r.advisory,'allowed_at_check');assert.equal((await command(db.pool,f.writer,'create',f.input,'create')).replayed,true);
  await assert.rejects(command(db.pool,f.writer,'create',{...f.input,reason:'Different'},'create'),{code:'IDEMPOTENCY_CONFLICT'});
  await command(db.pool,f.writer,'submit',{reason:'Submit request'},'submit',r.id,1);
  const submitted:any=await read(db.pool,f.writer,'get',{id:r.id});
  await assert.rejects(command(db.pool,f.writer,'review',{reason:'Self review',sha256:submitted.sha256},'self',r.id,2),{code:'SEPARATE_REVIEWER_REQUIRED'});
  await assert.rejects(command(db.pool,f.reviewer,'review',{reason:'Wrong hash',sha256:'0'.repeat(64)},'wrong',r.id,2),{code:'PREVIEW_CONFLICT'});
  const accepted=await command(db.pool,f.reviewer,'review',{reason:'Independent request review',sha256:submitted.sha256},'review',r.id,2);
  assert.equal(accepted.result.record.state,'reviewed');assert.equal(accepted.result.record.reviewedBy,f.reviewer.subject);
  assert.equal((await command(db.pool,f.reviewer,'review',{reason:'Independent request review',sha256:submitted.sha256},'review',r.id,2)).replayed,true);
  await assert.rejects(command(db.pool,f.writer,'withdraw',{reason:'Cannot erase reviewed request'},'withdraw-reviewed',r.id,3),{code:'INVALID_STATE'});
  assert.deepEqual((await withScope(db.pool,f.writer,c=>c.query('SELECT * FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows,before);
  const history:any=await read(db.pool,f.writer,'versions',{id:r.id});assert.deepEqual(history.records.map((v:any)=>v.action),['create','submit','review']);
  assert.equal((await jobIdentityManifest(db.pool,f.writer)).versions.length,3);
  await assert.rejects(withScope(db.pool,f.writer,c=>c.query("UPDATE roof_ops.job_identity_request_version SET reason='tamper' WHERE record_id=$1",[r.id])),{code:'42501'});
 }finally{await db.close();}
});

test('request rechecks dependencies and current authority without disclosing retained private records',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=(await command(db.pool,f.writer,'create',f.input,'stale-create')).result.record;
  const noChange={...f.input,target:{...f.input.target,branchId:branchAId}};
  await assert.rejects(command(db.pool,f.writer,'create',noChange,'no-change'),{code:'JOB_IDENTITY_NO_CHANGE'});
  await uploadDocument(db.pool,f.writer,{jobId:f.job.id,key:'request-proof',filename:'proof.png',mediaType:'image/png',bytes:receiptPng});
  await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Stale evidence'},'stale-submit',r.id,1),{code:'JOB_IDENTITY_REQUEST_STALE'});
  const retained=(await command(db.pool,f.writer,'create',f.input,'retained-create')).result.record;assert.equal(retained.advisory,'retained_dependency');
  assert.ok(!JSON.stringify(retained).includes('proof.png'));
  await command(db.pool,f.writer,'submit',{reason:'Request only'},'retained-submit',retained.id,1);const submitted:any=await read(db.pool,f.writer,'get',{id:retained.id});
  await command(db.pool,f.reviewer,'review',{reason:'Review request only; no transfer',sha256:submitted.sha256},'retained-review',retained.id,2);
  await assert.rejects(read(db.pool,{...f.writer,branchIds:[branchAId]},'get',{id:retained.id}),{code:'FORBIDDEN'});
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));
  try{await assert.rejects(read(db.pool,f.writer,'get',{id:retained.id}),{code:'FORBIDDEN'});}finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));}
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'job-identity:read') WHERE id=$1",[f.writer.subject]);
  await assert.rejects(read(db.pool,f.writer,'get',{id:retained.id}),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'job-identity:read') WHERE id=$1",[f.writer.subject]);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.writer.subject]);
  await assert.rejects(read(db.pool,f.writer,'get',{id:retained.id}),{code:'FORBIDDEN'});
  await assert.rejects(command(db.pool,f.writer,'create',f.input,'missing-property-authority'),{code:'FORBIDDEN'});
 }finally{await db.close();}
});

test('coherent restore retains proposal history and detects altered immutable versions',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=(await command(db.pool,f.writer,'create',f.input,'restore-create')).result.record;
  await command(db.pool,f.writer,'submit',{reason:'Review request'},'restore-submit',r.id,1);
  const before=await jobIdentityManifest(db.pool,f.writer);
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.job_identity_request_version SET reason='tampered' WHERE record_id=$1 AND number=2",[r.id]));
  await assert.rejects(jobIdentityManifest(db.pool,f.writer),{code:'JOB_IDENTITY_REQUEST_INTEGRITY'});
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.job_identity_request_version SET reason='Review request' WHERE record_id=$1 AND number=2",[r.id]));
  assert.deepEqual(await jobIdentityManifest(db.pool,f.writer),before);
  const request:any={kind:'jobs',key:'request-restore-job',payload:{branchId:branchAId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'REQUEST-RESTORE',name:'Synthetic recovery job'}};await createRecord(db.pool,f.writer,request);
  const restored:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.writer,request,replaceSyntheticSchema:true});assert.equal(restored.jobIdentityMatch,true);assert.equal(restored.jobIdentityRequests,1);assert.equal(restored.jobIdentityVersions,2);
 }finally{await db.close();}
});

test('current job branch, captured branches and member grants are required for history and replay',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),third='10000000-0000-4000-8000-000000000099';
  await withScope(db.owner,f.writer,c=>c.query("INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,'REQUEST-C','Request C')",[f.writer.tenantId,f.writer.entityId,third]));
  try{
   const first=await command(db.pool,f.writer,'create',f.input,'third-branch-create'),r=first.result.record;
   await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_append(branch_ids,$2::uuid) WHERE id=$1',[f.writer.subject,third]);
   const wide={...f.writer,branchIds:[...f.writer.branchIds,third]};
   await editRecord(db.pool,wide,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{branchId:third}});
   for(const k of ['get','versions'] as const)await assert.rejects(read(db.pool,f.writer,k,{id:r.id}),{code:'FORBIDDEN'});
   await assert.rejects(command(db.pool,f.writer,'create',f.input,'third-branch-create'),{code:'FORBIDDEN'});
   assert.equal((await read(db.pool,wide,'get',{id:r.id}) as any).id,r.id);
   await editRecord(db.pool,wide,{kind:'jobs',id:f.job.id,expectedRevision:2,payload:{branchId:branchAId}});
  }finally{await withScope(db.owner,f.writer,c=>c.query('DELETE FROM roof_ops.branch WHERE id=$1',[third]));}
 }finally{await db.close();}
});

test('concurrent branch deactivation fences request creation under runtime permissions',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1}),blocker=await db.owner.connect();let locked=false;
 try{
  const f=await fixture(db),pid=(await parallel.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  await blocker.query('BEGIN');locked=true;await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.writer.tenantId,f.writer.entityId]);
  await blocker.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]);
  const creation=command(parallel,f.writer,'create',f.input,'disabled-race').then(value=>({value}),(error:any)=>({error}));
  const deadline=Date.now()+15000;let waiting=false;
  while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}
  assert.equal(waiting,true);await blocker.query('COMMIT');locked=false;
  const result:any=await creation;assert.equal(result.error?.code,'FORBIDDEN');
  assert.equal((await withScope(db.owner,f.writer,c=>c.query('SELECT count(*)::int n FROM roof_ops.job_identity_request'))).rows[0].n,0);
 }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));await parallel.end();await db.close();}
});

test('manifest detects coherently altered source revision and unexpected target fields',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=(await command(db.pool,f.writer,'create',f.input,'coherent-create')).result.record;
  await withScope(db.owner,f.writer,async c=>{
   for(const mode of ['future-revision','extra-target-field']){
    await c.query('SAVEPOINT corruption');
    try{
     const v=(await c.query('SELECT * FROM roof_ops.job_identity_request_version WHERE record_id=$1',[r.id])).rows[0],changed=structuredClone(v.snapshot);
     if(mode==='future-revision')changed.source.revision=999;else changed.target.extra='unexpected';
     await c.query('UPDATE roof_ops.job_identity_request SET source=$2,target=$3 WHERE id=$1',[r.id,changed.source,changed.target]);
     await c.query('UPDATE roof_ops.job_identity_request_version SET snapshot=$2,snapshot_sha256=$3 WHERE id=$1',[v.id,changed,proposalHash(changed)]);
     const p={jobId:r.jobId,jobRevision:changed.source.revision,target:changed.target,reason:changed.reason};
     await c.query('UPDATE roof_ops.job_identity_request_command SET request_hash=$2,response=$3 WHERE record_id=$1',[r.id,proposalHash({action:'create',recordId:null,expected:null,p}),{record:changed,versionId:v.id}]);
     await assert.rejects(scopedJobIdentityManifest(c,f.writer),{code:'JOB_IDENTITY_REQUEST_INTEGRITY'});
    }finally{await c.query('ROLLBACK TO SAVEPOINT corruption');await c.query('RELEASE SAVEPOINT corruption');}
   }
  });
 }finally{await db.close();}
});

test('new request tables enforce forced RLS and restricted runtime privileges; readiness fails if RLS is disabled',async()=>{
 const db=await setupDatabase();let app:any;try{
  const tables=['job_identity_request','job_identity_request_version','job_identity_request_command'];
  const roles=(await db.pool.query(`SELECT r.rolsuper,r.rolbypassrls,
   (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='roof_ops' AND c.relname=ANY($1::text[]) AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>r.oid) AS protected,
   has_table_privilege(current_user,'roof_ops.job_identity_request','DELETE') AS root_delete,
   has_column_privilege(current_user,'roof_ops.job_identity_request','source','UPDATE') AS root_source_update,
   has_table_privilege(current_user,'roof_ops.job_identity_request_version','UPDATE,DELETE') AS version_mutation,
   has_table_privilege(current_user,'roof_ops.job_identity_request_command','UPDATE,DELETE') AS command_mutation
   FROM pg_roles r WHERE r.rolname=current_user`,[tables])).rows[0];
  assert.equal(roles.rolsuper,false);assert.equal(roles.rolbypassrls,false);assert.equal(roles.protected,3);
  assert.equal(roles.root_delete,false);assert.equal(roles.root_source_update,false);assert.equal(roles.version_mutation,false);assert.equal(roles.command_mutation,false);
  app=createApp({pool:db.pool,authenticate:async()=>tenantAWriter});
  assert.equal((await app.inject('/ready')).statusCode,200);
  await db.owner.query('ALTER TABLE roof_ops.job_identity_request_version DISABLE ROW LEVEL SECURITY');
  try{assert.equal((await app.inject('/ready')).statusCode,503);}
  finally{await db.owner.query('ALTER TABLE roof_ops.job_identity_request_version ENABLE ROW LEVEL SECURITY');await db.owner.query('ALTER TABLE roof_ops.job_identity_request_version FORCE ROW LEVEL SECURITY');}
  assert.equal((await app.inject('/ready')).statusCode,200);
 }finally{await app?.close();await db.close();}
});
