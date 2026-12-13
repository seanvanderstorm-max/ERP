import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id,branchBId} from './helpers/principals.js';
import {receiptPng} from './helpers/material-receipt-fixture.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {uploadDocument,retireDocument} from '../src/documents/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';
import {databaseEnvironment} from '../src/config.js';
import {contractFixture,acceptance,newJob} from './helpers/contract-fixture.js';
import {contractCommand} from '../src/contracts/service.js';
import {withScope} from '../src/db/scope.js';

async function fixture(db:any){
 await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));
 const ctx={...tenantAWriter,branchIds:[branchAId,branchA2Id],grants:[...tenantAWriter.grants,'documents:read','documents:upload','documents:delete']};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'check-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'check-property',payload:{customerId:customer.id,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const other=(await createRecord(db.pool,ctx,{kind:'properties',key:'check-other-property',payload:{customerId:customer.id,addressLine1:'20 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 async function job(key:string){return (await createRecord(db.pool,ctx,{kind:'jobs',key,payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:key,name:'Synthetic job'}})).result.record;}
 return {ctx,customer,property,other,job};
}
const path=(id:string)=>'/v1/operating-records/jobs/'+id+'/identity-check';

test('identity preview is scoped, generic, revision checked and never changes job or audit records',async()=>{
 const db=await setupDatabase();let app:any;try{
  const f=await fixture(db),job=await f.job('CHECK-JOB'),ctx=f.ctx;
  const auth=async(header:string|undefined)=>{
   if(header==='Bearer writer')return ctx;
   if(header==='Bearer job-only')return {...ctx,grants:['jobs:read','jobs:update']};
   if(header==='Bearer read')return {...ctx,grants:['jobs:read']};
   if(header==='Bearer other-branch')return {...ctx,branchIds:[branchA2Id]};
   if(header==='Bearer other-tenant')return tenantBWriter;
   throw new ApiError('UNAUTHENTICATED',401,'Authentication required');
  };
  app=createApp({pool:db.pool,authenticate:auth});
  const current={branchId:branchAId,customerId:f.customer.id,propertyId:f.property.id},changed={...current,branchId:branchA2Id},request=(payload:any,authorization='Bearer writer',match='1')=>app.inject({method:'POST',url:path(job.id),headers:{authorization,'if-match':match},payload});
  const before=await withScope(db.pool,ctx,c=>c.query('SELECT (SELECT count(*)::int FROM roof_ops.audit_event) audit,(SELECT count(*)::int FROM roof_ops.job) jobs,(SELECT revision FROM roof_ops.job WHERE id=$1) revision',[job.id]));
  let r=await request(current);assert.equal(r.statusCode,200);assert.deepEqual(r.json(),{status:'no_change',revision:1,advisory:true});assert.equal(r.headers['cache-control'],'no-store');
  r=await request(changed,'Bearer job-only');assert.equal(r.statusCode,200);assert.deepEqual(r.json(),{status:'allowed_at_check',revision:1,advisory:true});
  r=await request({...current,propertyId:f.other.id});assert.deepEqual(r.json(),{status:'allowed_at_check',revision:1,advisory:true});
  assert.equal((await request(current,'Bearer read')).statusCode,403);assert.equal((await request(current,'Bearer other-branch')).statusCode,404);assert.equal((await request(current,'Bearer other-tenant')).statusCode,404);
  assert.equal((await request({...current,branchId:branchBId})).statusCode,403);assert.equal((await request(current,'Bearer writer','2')).json().error,'REVISION_CONFLICT');
  assert.equal((await request({...current,propertyId:f.customer.id})).statusCode,422);assert.equal((await request({...current,extra:true})).statusCode,400);assert.equal((await request({branchId:branchAId})).statusCode,400);assert.equal((await request(current,'Bearer writer','invalid')).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:path(job.id),headers:{'if-match':'1'},payload:current})).statusCode,401);
  await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));
  try{assert.equal((await request(changed)).statusCode,422);}finally{await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));}
  assert.deepEqual((await withScope(db.pool,ctx,c=>c.query('SELECT (SELECT count(*)::int FROM roof_ops.audit_event) audit,(SELECT count(*)::int FROM roof_ops.job) jobs,(SELECT revision FROM roof_ops.job WHERE id=$1) revision',[job.id]))).rows,before.rows);
  // A preview is only advisory: a later evidence capture blocks the save.
  const file=(await uploadDocument(db.pool,ctx,{jobId:job.id,key:'check-doc',filename:'private.png',mediaType:'image/png',bytes:receiptPng})).result;assert.equal(file.version.scanState,'quarantined');
  r=await request(changed,'Bearer job-only');assert.deepEqual(r.json(),{status:'retained_dependency',revision:1,advisory:true});
  r=await app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+job.id,headers:{authorization:'Bearer writer','if-match':'1'},payload:{branchId:branchA2Id}});assert.equal(r.statusCode,409);assert.equal(r.json().error,'JOB_BRANCH_EVIDENCE_LOCKED');
  await retireDocument(db.pool,ctx,job.id,file.document.id,1);r=await request(changed,'Bearer job-only');assert.deepEqual(r.json(),{status:'retained_dependency',revision:1,advisory:true});
  r=await request(current);assert.deepEqual(r.json(),{status:'no_change',revision:1,advisory:true});
  const unchanged=await editRecord(db.pool,ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchAId,name:'Same branch remains editable'}});assert.equal(unchanged.record.revision,2);
 }finally{try{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));}finally{await app?.close();await db.close();}}
});

test('job document upload and branch edit serialize in both lock orders',async()=>{
 for(const first of ['document','edit']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl;
  const docPool=new Pool({connectionString:url,max:1}),editPool=new Pool({connectionString:url,max:1}),blocker=await db.owner.connect();let locked=false;
  try{
   const f=await fixture(db),job=await f.job('CHECK-DOC-RACE');
   const docPid=(await docPool.query('SELECT pg_backend_pid() pid')).rows[0].pid,editPid=(await editPool.query('SELECT pg_backend_pid() pid')).rows[0].pid;
   await blocker.query('BEGIN');locked=true;await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);
   await blocker.query('SELECT id FROM roof_ops.job WHERE id=$1 FOR UPDATE',[job.id]);
   const startDoc=()=>uploadDocument(docPool,f.ctx,{jobId:job.id,key:'check-race-doc',filename:'race.png',mediaType:'image/png',bytes:receiptPng}).then(value=>({value}),(error:any)=>({error}));
   const startEdit=()=>editRecord(editPool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}).then(value=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+15000;while(Date.now()<deadline){const q=await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid]);if(q.rows[0].waiting)return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected operation to wait for the job row lock');}
   let doc:Promise<any>,edit:Promise<any>;
   if(first==='document'){doc=startDoc();await waiting(docPid);edit=startEdit();await waiting(editPid);}else{edit=startEdit();await waiting(editPid);doc=startDoc();await waiting(docPid);}
   await blocker.query('COMMIT');locked=false;const [uploaded,moved]=await Promise.all([doc,edit]);
   if(first==='document'){
    assert.equal(uploaded.error,undefined);assert.equal(moved.error?.code,'JOB_BRANCH_EVIDENCE_LOCKED');
   }else{
    assert.equal(moved.error,undefined);assert.equal(moved.value.record.branchId,branchA2Id);
    // A concurrent update can cause the authorization join to re-evaluate and
    // return NOT_FOUND. It must leave no partial evidence; the same command is
    // then safe to retry against the newly committed branch.
    if(uploaded.error){
     assert.equal(uploaded.error.code,'NOT_FOUND');
     assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.document WHERE job_id=$1',[job.id]))).rows[0].n,0);
     const retried=await uploadDocument(docPool,f.ctx,{jobId:job.id,key:'check-race-doc',filename:'race.png',mediaType:'image/png',bytes:receiptPng});assert.equal(retried.replayed,false);
    }
   }
   const current=(await withScope(db.pool,f.ctx,c=>c.query('SELECT branch_id FROM roof_ops.job WHERE id=$1',[job.id]))).rows[0].branch_id;assert.equal(current,first==='document'?branchAId:branchA2Id);
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await docPool.end();await editPool.end();await db.close();}
 }
});

test('advisory check includes retained composite takeoff and contract identities',async()=>{
 {const db=await setupDatabase();let app:any;try{
   const f=await fixture(db),target=await f.job('CHECK-FK-TARGET'),donor=await f.job('CHECK-FK-DONOR');
   const file=(await uploadDocument(db.pool,f.ctx,{jobId:donor.id,key:'check-fk-donor',filename:'proof.png',mediaType:'image/png',bytes:receiptPng})).result,id=randomUUID();
   // This intentionally inconsistent, owner-only synthetic fixture isolates
   // the composite takeoff FK from the job-document guard. It is never used
   // as a real takeoff and is removed after the checks.
   await withScope(db.owner,f.ctx,c=>c.query(`INSERT INTO roof_ops.takeoff(tenant_id,entity_id,id,job_id,branch_id,customer_id,property_id,title,document_id,source_version_id,source_snapshot,input,state,prepared_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,'Synthetic FK check',$8,$9,'{}','{}','intake','test',1)`,[f.ctx.tenantId,f.ctx.entityId,id,target.id,target.branchId,target.customerId,target.propertyId,file.document.id,file.version.id]));
   try{
    app=createApp({pool:db.pool,authenticate:async()=>f.ctx});const payload={branchId:branchAId,customerId:f.customer.id,propertyId:f.other.id};
    const checked=await app.inject({method:'POST',url:path(target.id),headers:{'if-match':'1'},payload});assert.deepEqual(checked.json(),{status:'retained_dependency',revision:1,advisory:true});
    const edit=await app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+target.id,headers:{'if-match':'1'},payload:{propertyId:f.other.id}});assert.equal(edit.statusCode,422);assert.equal(edit.json().error,'INVALID_RELATIONSHIP');
   }finally{await withScope(db.owner,f.ctx,c=>c.query('DELETE FROM roof_ops.takeoff WHERE id=$1',[id]));}
  }finally{await app?.close();await db.close();}}
 {const db=await setupDatabase();let app:any;try{
   const f=await contractFixture(db),ctx={...f.ctx,branchIds:[...f.ctx.branchIds,branchA2Id]},r=(await f.record()).result.record;
   await contractCommand(db.pool,f.reviewer,'accept',acceptance(r),'check-contract-accept',r.id,1,f.contractOptions);
   const {job}=(await contractCommand(db.pool,f.ctx,'convert',newJob('CHECK-CONTRACT'),'check-contract-convert',r.id,2,f.contractOptions)).result;
   const other=(await createRecord(db.pool,ctx,{kind:'properties',key:'check-contract-property',payload:{customerId:job.customerId,addressLine1:'30 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
   app=createApp({pool:db.pool,authenticate:async()=>ctx});
   const payload={branchId:job.branchId,customerId:job.customerId,propertyId:other.id},checked=await app.inject({method:'POST',url:path(job.id),headers:{'if-match':String(job.revision)},payload});
   assert.deepEqual(checked.json(),{status:'retained_dependency',revision:job.revision,advisory:true});
  }finally{await app?.close();await db.close();}}
});
