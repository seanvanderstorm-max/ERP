import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {branchA2Id} from './helpers/principals.js';
import {bankPreparationFixture} from './helpers/bank-preparation-fixture.js';
import {receiptScanner} from './helpers/material-receipt-fixture.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {uploadDocument} from '../src/documents/service.js';
import {bankPreparationCommand} from '../src/bank-preparation/service.js';
import {bankPreparationManifest} from '../src/bank-preparation/manifest.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';

test('branch changes preserve every retained bank proof without blocking unrelated or same-branch edits',async()=>{
 const db=await setupDatabase();try{
  const f=await bankPreparationFixture(db);
  const before=await bankPreparationManifest(db.pool,f.writer);
  const jobBefore=await withScope(db.pool,f.writer,c=>c.query('SELECT revision,branch_id FROM roof_ops.job WHERE id=$1',[f.job.id]));
  const auditBefore=await withScope(db.pool,f.writer,c=>c.query('SELECT count(*)::int AS n FROM roof_ops.audit_event WHERE object_id=$1',[f.job.id]));
  const jobOnly={...f.writer,grants:['jobs:read','jobs:update']};
  await assert.rejects(editRecord(db.pool,jobOnly,{kind:'jobs',id:f.job.id,expectedRevision:jobBefore.rows[0].revision,payload:{branchId:branchA2Id}}),{code:'JOB_BRANCH_EVIDENCE_LOCKED',status:409,message:'This job cannot change branches while retained records depend on it.'});
  assert.deepEqual((await withScope(db.pool,f.writer,c=>c.query('SELECT revision,branch_id FROM roof_ops.job WHERE id=$1',[f.job.id]))).rows,jobBefore.rows);
  assert.equal((await withScope(db.pool,f.writer,c=>c.query('SELECT count(*)::int AS n FROM roof_ops.audit_event WHERE object_id=$1',[f.job.id]))).rows[0].n,auditBefore.rows[0].n);
  assert.deepEqual(await bankPreparationManifest(db.pool,f.writer),before);
  const same=await editRecord(db.pool,f.writer,{kind:'jobs',id:f.job.id,expectedRevision:jobBefore.rows[0].revision,payload:{branchId:f.job.branchId.toUpperCase(),name:'Same branch remains editable'}});
  assert.equal(same.record.branchId,f.job.branchId);
  const other=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'guard-unrelated',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'GUARD-UNRELATED',name:'Unreferenced'}})).result.record;
  const moved=await editRecord(db.pool,f.writer,{kind:'jobs',id:other.id,expectedRevision:1,payload:{branchId:branchA2Id}});assert.equal(moved.record.branchId,branchA2Id);
  // The only reference is buried in an older immutable snapshot and is uppercase.
  // Owner mutation is an isolated corruption fixture; it is restored immediately.
  const nested=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'guard-nested',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'GUARD-NESTED',name:'Nested history'}})).result.record;
  const prior=await withScope(db.owner,f.writer,c=>c.query('SELECT id,snapshot FROM roof_ops.bank_preparation_version ORDER BY created_at LIMIT 1'));
  const v=prior.rows[0];
  try{
   const id=nested.id.toUpperCase();
   for(const extra of [
    {jobId:id},
    {wrapper:[{jobId:id}]},
    {wrapper:[[[{packet:{sourceProofs:[{jobId:id}]}}]]]},
    {wrapper:[null,5,false,'malformed',{jobId:null},{jobId:42},[{jobId:id}]]}
   ]){
    await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.bank_preparation_version SET snapshot=$2 WHERE id=$1',[v.id,{...v.snapshot,...extra}]));
    await assert.rejects(editRecord(db.pool,f.writer,{kind:'jobs',id:nested.id,expectedRevision:1,payload:{branchId:branchA2Id}}),{code:'JOB_BRANCH_EVIDENCE_LOCKED'});
   }
  }finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.bank_preparation_version SET snapshot=$2 WHERE id=$1',[v.id,v.snapshot]));}
  assert.deepEqual(await bankPreparationManifest(db.pool,f.writer),before);
 }finally{await db.close();}
});

test('capture-first and transfer-first both serialize bank evidence and branch changes',async()=>{
 for(const first of ['capture','transfer']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl;
  const capturePool=new Pool({connectionString:url,max:1}),transferPool=new Pool({connectionString:url,max:1});
  const blocker=await db.owner.connect();let locked=false;
  try{
   const f=await bankPreparationFixture(db);
   const job=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'guard-race-job',payload:{branchId:branchA2Id,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'GUARD-RACE',name:'Capture race'}})).result.record;
   const bytes=Buffer.from('external_id,posted_date,description,amount_cents\nGUARD-RACE,'+f.day+',Synthetic race,250\n');
   const file=(await uploadDocument(db.pool,f.writer,{jobId:job.id,key:'guard-race-proof',filename:'bank.csv',mediaType:'text/csv',bytes},{scanner:receiptScanner})).result;
   const ref={jobId:job.id,documentId:file.document.id,versionId:file.version.id},data=f.importData({ref},{documents:[ref]});
   const capturePid=(await capturePool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,transferPid=(await transferPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await blocker.query('BEGIN');await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',f.writer.tenantId,f.writer.entityId])]);locked=true;
   const startCapture=()=>bankPreparationCommand(capturePool,f.writer,'create',{kind:'import',data},'guard-race-capture').then((value:any)=>({value}),(error:any)=>({error}));
   const startTransfer=()=>editRecord(transferPool,f.writer,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:f.job.branchId}}).then((value:any)=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){
    const deadline=Date.now()+10000;
    let observed:any;
    while(Date.now()<deadline){const q=await db.owner.query("SELECT locktype,granted FROM pg_locks WHERE pid=$1 AND NOT granted",[pid]);observed=q.rows;if(q.rows.some((r:any)=>r.locktype==='advisory'))return;await new Promise(resolve=>setTimeout(resolve,20));}
    throw new Error('Expected operation to wait for the entity advisory lock; pending locks: '+JSON.stringify(observed));
   }
   let capture:Promise<any>,transfer:Promise<any>;
   if(first==='capture'){capture=startCapture();await waiting(capturePid);transfer=startTransfer();await waiting(transferPid);}
   else{transfer=startTransfer();await waiting(transferPid);capture=startCapture();await waiting(capturePid);}
   await blocker.query('COMMIT');locked=false;
   const [captured,moved]=await Promise.all([capture,transfer]);assert.equal(captured.error,undefined);
   const evidence=captured.value.result.record.packet.documents.find((d:any)=>d.jobId===job.id);assert.ok(evidence);
   // The retained statement document predates both operations. Even when the
   // transfer queues first, document privacy blocks it; accounting capture
   // retains the original branch in both orderings.
   assert.equal(moved.error?.code,'JOB_BRANCH_EVIDENCE_LOCKED');assert.equal(evidence.branchId,branchA2Id);
   await bankPreparationManifest(db.pool,f.writer);
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await capturePool.end();await transferPool.end();await db.close();}
 }
});

test('every bank version and journal table protects deeply nested retained references',async()=>{
 const db=await setupDatabase();try{
  const f=await bankPreparationFixture(db);
  const job=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'guard-tables-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'GUARD-TABLES',name:'Each retained table'}})).result.record;
  // Test-only owner inserts create one isolated reference in each table; no
  // synthetic row is treated as a valid accounting record or exported.
  for(const [recordTable,versionTable,kind] of [
   ['bank_review_record','bank_review_version','review'],
   ['bank_adjustment_record','bank_adjustment_version','policy'],
   ['bank_adjustment_shadow_record','bank_adjustment_shadow_version','policy']
  ]){
   const recordId=randomUUID(),versionId=randomUUID(),snapshot={id:recordId,revision:1,packet:{source:{snapshot:{packet:{documents:[{jobId:job.id.toUpperCase()}]}}}}};
   await withScope(db.owner,f.writer,async c=>{
    await c.query(`INSERT INTO roof_ops.${recordTable}(tenant_id,entity_id,id,kind,state,data,packet,prepared_by,revision) VALUES($1,$2,$3,$4,'voided','{}','{}','test',1)`,[f.writer.tenantId,f.writer.entityId,recordId,kind]);
    await c.query(`INSERT INTO roof_ops.${versionTable}(tenant_id,entity_id,id,record_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,1,'create','','test','test',$5,$6)`,[f.writer.tenantId,f.writer.entityId,versionId,recordId,snapshot,'0'.repeat(64)]);
   });
   try{await assert.rejects(editRecord(db.pool,f.writer,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}),{code:'JOB_BRANCH_EVIDENCE_LOCKED'});}
   finally{await withScope(db.owner,f.writer,async c=>{await c.query(`DELETE FROM roof_ops.${versionTable} WHERE id=$1`,[versionId]);await c.query(`DELETE FROM roof_ops.${recordTable} WHERE id=$1`,[recordId]);});}
  }
  const recordId=randomUUID(),journalId=randomUUID();
  await withScope(db.owner,f.writer,async c=>{
   await c.query(`INSERT INTO roof_ops.bank_adjustment_shadow_record(tenant_id,entity_id,id,kind,state,data,packet,prepared_by,revision) VALUES($1,$2,$3,'entry','voided','{}','{}','test',1)`,[f.writer.tenantId,f.writer.entityId,recordId]);
   await c.query(`INSERT INTO roof_ops.bank_adjustment_shadow_journal(tenant_id,entity_id,id,request_id,kind,source_id,source_version_id,payload,sha256) VALUES($1,$2,$3,$4,'entry',$5,$6,$7,$8)`,[f.writer.tenantId,f.writer.entityId,journalId,recordId,randomUUID(),randomUUID(),{source:{packet:{sourceProofs:[{jobId:job.id}]}}},'0'.repeat(64)]);
  });
  try{await assert.rejects(editRecord(db.pool,f.writer,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}),{code:'JOB_BRANCH_EVIDENCE_LOCKED'});}
  finally{await withScope(db.owner,f.writer,async c=>{await c.query('DELETE FROM roof_ops.bank_adjustment_shadow_journal WHERE id=$1',[journalId]);await c.query('DELETE FROM roof_ops.bank_adjustment_shadow_record WHERE id=$1',[recordId]);});}
  const moved=await editRecord(db.pool,f.writer,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}});assert.equal(moved.record.branchId,branchA2Id);
 }finally{await db.close();}
});