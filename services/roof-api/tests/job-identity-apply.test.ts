import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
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

async function fixture(db:any){
 const branches=[branchAId,branchA2Id],grants=[...operatingGrants];
 async function member(subject:string,allowed=grants){const m=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:branches,grants:allowed,operator:'synthetic-test',reason:'Identity application test'});return {...tenantAWriter,subject:m.id,branchIds:branches,grants:allowed};}
 const writer=await member('apply-writer'),reviewer=await member('apply-reviewer',grants.filter(g=>g!=='jobs:update'));
 const customer=(await createRecord(db.pool,writer,{kind:'customers',key:'apply-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,writer,{kind:'properties',key:'apply-property',payload:{customerId:customer.id,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,writer,{kind:'jobs',key:'apply-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'APPLY-TEST',name:'Synthetic job'}})).result.record;
 const input={jobId:job.id,jobRevision:job.revision,target:{branchId:branchA2Id,customerId:customer.id,propertyId:property.id},reason:'Correct branch'};
 return {writer,reviewer,job,input};
}
async function reviewed(db:any,f:any,key='case'){
 const r=(await command(db.pool,f.writer,'create',f.input,key+'-create')).result.record;
 await command(db.pool,f.writer,'submit',{reason:'Send for review'},key+'-submit',r.id,1);
 const submitted:any=await read(db.pool,f.writer,'get',{id:r.id});
 await command(db.pool,f.reviewer,'review',{reason:'Independently reviewed',sha256:submitted.sha256},key+'-review',r.id,2);
 return await read(db.pool,f.writer,'get',{id:r.id}) as any;
}

test('reviewed correction applies once, audits the job, replays exactly, and retains coherent history',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=await reviewed(db,f),payload={reason:'Apply reviewed correction',sha256:r.sha256};
  await assert.rejects(command(db.pool,f.writer,'apply',{...payload,sha256:'0'.repeat(64)},'wrong',r.id,3),{code:'PREVIEW_CONFLICT'});
  const first:any=await command(db.pool,f.writer,'apply',payload,'apply',r.id,3);
  assert.equal(first.result.record.state,'applied');assert.equal(first.result.record.reviewedBy,f.reviewer.subject);
  assert.equal(first.result.job.branchId,branchA2Id);assert.equal(first.result.job.revision,2);assert.ok(first.result.auditEventId);
  assert.deepEqual((await command(db.pool,f.writer,'apply',payload,'apply',r.id,3)).result,first.result);
  await assert.rejects(command(db.pool,f.writer,'apply',{...payload,reason:'Changed'},'apply',r.id,3),{code:'IDEMPOTENCY_CONFLICT'});
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'again',r.id,4),{code:'INVALID_STATE'});
  const manifest=await jobIdentityManifest(db.pool,f.writer);assert.equal(manifest.versions.length,4);
  const audit=await withScope(db.pool,f.writer,c=>c.query("SELECT * FROM roof_ops.audit_event WHERE id=$1",[first.result.auditEventId]));
  assert.equal(audit.rows[0].before_revision,1);assert.equal(audit.rows[0].after_revision,2);assert.equal(audit.rows[0].command_id,first.result.versionId);
  const restricted={...f.writer,branchIds:[branchA2Id]};await assert.rejects(command(db.pool,restricted,'apply',payload,'apply',r.id,3),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'job-identity:apply') WHERE id=$1",[f.writer.subject]);
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'apply',r.id,3),{code:'FORBIDDEN'});
 }finally{await db.close();}
});

test('apply requires current job update authority as well as separate apply permission',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=await reviewed(db,f),payload={reason:'Apply',sha256:r.sha256};
  await assert.rejects(command(db.pool,f.reviewer,'apply',payload,'no-job-update',r.id,3),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'job-identity:apply') WHERE id=$1",[f.writer.subject]);
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'revoked',r.id,3),{code:'FORBIDDEN'});
  const job=(await withScope(db.pool,f.writer,c=>c.query('SELECT revision,branch_id FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows[0];assert.equal(job.revision,1);assert.equal(job.branch_id,branchAId);
 }finally{await db.close();}
});

test('changed job or newly retained document prevents application without modifying the job',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=await reviewed(db,f),payload={reason:'Apply',sha256:r.sha256};
  await uploadDocument(db.pool,f.writer,{jobId:f.job.id,key:'apply-evidence',filename:'evidence.png',mediaType:'image/png',bytes:receiptPng});
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'document-block',r.id,3),{code:'JOB_IDENTITY_REQUEST_STALE'});
  const blocked=(await withScope(db.pool,f.writer,c=>c.query('SELECT revision,branch_id FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows[0];assert.equal(blocked.revision,1);assert.equal(blocked.branch_id,branchAId);
  const retained=await reviewed(db,f,'retained');assert.equal(retained.advisory,'retained_dependency');
  await assert.rejects(command(db.pool,f.writer,'apply',{reason:'Cannot override evidence',sha256:retained.sha256},'retained-apply',retained.id,3),{code:'JOB_IDENTITY_RETAINED'});
  await editRecord(db.pool,f.writer,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{name:'Edited'}});
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'stale-job',r.id,3),{code:'REVISION_CONFLICT'});
 }finally{await db.close();}
});

test('review proof tampering prevents job updates and is detected before mutation',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=await reviewed(db,f),payload={reason:'Apply',sha256:r.sha256};
  const v=(await withScope(db.owner,f.writer,c=>c.query("SELECT id FROM roof_ops.job_identity_request_version WHERE record_id=$1 AND number=3",[r.id]))).rows[0];
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.job_identity_request_version SET action='submit' WHERE id=$1",[v.id]));
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'invalid-review-action',r.id,3),{code:'JOB_IDENTITY_REQUEST_INTEGRITY'});
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.job_identity_request_version SET action='review' WHERE id=$1",[v.id]));
  const cmd=(await withScope(db.owner,f.writer,c=>c.query("SELECT key,subject,request_hash FROM roof_ops.job_identity_request_command WHERE record_id=$1 AND response->>'versionId'=$2",[r.id,v.id]))).rows[0];
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.job_identity_request_command SET request_hash=$3 WHERE subject=$1 AND key=$2',[cmd.subject,cmd.key,'0'.repeat(64)]));
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'invalid-review-hash',r.id,3),{code:'JOB_IDENTITY_REQUEST_INTEGRITY'});
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.job_identity_request_command SET request_hash=$3 WHERE subject=$1 AND key=$2',[cmd.subject,cmd.key,cmd.request_hash]));
  const job=(await withScope(db.pool,f.writer,c=>c.query('SELECT revision,branch_id FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows[0];assert.equal(job.revision,1);assert.equal(job.branch_id,branchAId);
  assert.equal((await command(db.pool,f.writer,'apply',payload,'valid-after-repair',r.id,3)).result.record.state,'applied');
 }finally{await db.close();}
});

test('concurrent application commits once and disabled target prevents application',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),r=await reviewed(db,f),payload={reason:'Apply',sha256:r.sha256};
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));
  await assert.rejects(command(db.pool,f.writer,'apply',payload,'disabled',r.id,3),{code:'FORBIDDEN'});
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));
  const outcomes=await Promise.allSettled([command(db.pool,f.writer,'apply',payload,'race-one',r.id,3),command(db.pool,f.writer,'apply',payload,'race-two',r.id,3)]);
  const succeeded=outcomes.filter(x=>x.status==='fulfilled'),failed=outcomes.filter(x=>x.status==='rejected');assert.equal(succeeded.length,1);assert.equal(failed.length,1);assert.equal((failed[0] as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');
  const count=(await withScope(db.pool,f.writer,c=>c.query("SELECT count(*)::int n FROM roof_ops.audit_event WHERE object_id=$1 AND action='update'",[f.job.id]))).rows[0].n;assert.equal(count,1);
  const job=(await withScope(db.pool,f.writer,c=>c.query('SELECT revision,branch_id FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows[0];assert.equal(job.revision,2);assert.equal(job.branch_id,branchA2Id);
 }finally{await db.close();}
});

test('synthetic backup restores applied request, job and audit, and detects restored audit tampering',async()=>{
 const db=await setupDatabase();let restoredRuntime:Pool|undefined,restoredOwner:Pool|undefined;try{
  const f=await fixture(db),r=await reviewed(db,f),applied:any=await command(db.pool,f.writer,'apply',{reason:'Apply before backup',sha256:r.sha256},'restore-apply',r.id,3);
  const request:any={kind:'jobs',key:'restore-extra-job',payload:{branchId:branchAId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'APPLY-RESTORE',name:'Synthetic recovery job'}};
  await createRecord(db.pool,f.writer,request);
  const report:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.writer,request,replaceSyntheticSchema:true});
  assert.equal(report.jobIdentityMatch,true);assert.equal(report.jobIdentityRequests,1);assert.equal(report.jobIdentityVersions,4);
  const cfg=databaseEnvironment(),runtime=new URL(cfg.databaseUrl),owner=new URL(cfg.migrationUrl);runtime.pathname='/'+cfg.restoreName;owner.pathname='/'+cfg.restoreName;
  restoredRuntime=new Pool({connectionString:runtime.href});restoredOwner=new Pool({connectionString:owner.href});
  const manifest=await jobIdentityManifest(restoredRuntime,f.writer);assert.equal(manifest.records[0].state,'applied');assert.equal(manifest.commands.length,4);
  const job=(await withScope(restoredRuntime,f.writer,c=>c.query('SELECT branch_id,revision FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows[0];assert.equal(job.branch_id,branchA2Id);assert.equal(job.revision,2);
  await withScope(restoredOwner,f.writer,async c=>{
   await c.query('SAVEPOINT audit_tamper');
   try{await c.query("UPDATE roof_ops.audit_event SET request_id='tampered' WHERE id=$1",[applied.result.auditEventId]);await assert.rejects(scopedJobIdentityManifest(c,f.writer),{code:'JOB_IDENTITY_REQUEST_INTEGRITY'});}
   finally{await c.query('ROLLBACK TO SAVEPOINT audit_tamper');await c.query('RELEASE SAVEPOINT audit_tamper');}
  });
  assert.equal((await jobIdentityManifest(restoredRuntime,f.writer)).sha256,manifest.sha256);
 }finally{await restoredRuntime?.end();await restoredOwner?.end();await db.close();}
});
