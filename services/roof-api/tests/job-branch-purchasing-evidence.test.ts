import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {completedEstimateSource} from './helpers/estimate-data.js';
import {branchAId,branchA2Id,tenantBWriter} from './helpers/principals.js';
import {estimateCommand} from '../src/estimates/service.js';
import {purchasingCommand,purchasingRead,purchasingManifest} from '../src/purchasing/service.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';

const vendor={name:'Synthetic supplier',contact:'Test contact',email:'vendor@example.invalid',phone:'',address:'Synthetic warehouse, TX',terms:'Net 30',state:'active'};
const terms={title:'Roof materials',destination:'20 Synthetic Inspection Lane, Austin TX 78701',neededBy:'2026-11-01',lineKeys:['roof'],taxCents:'9075',chargeCents:'2500',chargeReason:'Synthetic tax and delivery assumptions'};

// No contract, production plan, takeoff, or bank history exists on these jobs.
async function fixture(db:any){
 const f=await completedEstimateSource(db),ctx={...f.ctx,branchIds:[branchAId,branchA2Id]},reviewer={...ctx,subject:'independent-purchase-reviewer'};
 const estimate=(await estimateCommand(db.pool,ctx,'create',{title:'Purchase guard source',inspectionId:f.inspection.id,sourceRevision:3,commercial:f.commercial},'purchase-guard-estimate')).result.record;
 await estimateCommand(db.pool,ctx,'submit',{reason:'Ready for review'},'purchase-guard-estimate-submit',estimate.id,1);
 await estimateCommand(db.pool,reviewer,'approve',{notes:'Independently reviewed',acknowledgeLoss:false},'purchase-guard-estimate-approve',estimate.id,2);
 const supplier=(await purchasingCommand(db.pool,ctx,'vendor','create',{branchId:branchAId,vendor},'purchase-guard-vendor')).result.record;
 async function job(key:string){return (await createRecord(db.pool,ctx,{kind:'jobs',key,payload:{branchId:branchAId,customerId:f.customer.id,propertyId:f.property.id,number:key,name:'Standalone synthetic purchasing job',state:'draft'}})).result.record;}
 function orderInput(j:any){return {jobId:j.id,jobRevision:j.revision,vendorId:supplier.id,vendorRevision:1,estimateId:estimate.id,sourceRevision:3,terms};}
 return {...f,ctx,supplier,job,orderInput};
}
const expected={code:'JOB_BRANCH_EVIDENCE_LOCKED',status:409,message:'This job cannot change branches while retained records depend on it.'};

test('retained orders protect current and reassociated historical jobs without disclosing purchasing details',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),first=await f.job('PURCHASE-GUARD-ONE'),second=await f.job('PURCHASE-GUARD-TWO');
  const order=(await purchasingCommand(db.pool,f.ctx,'order','create',f.orderInput(first),'purchase-guard-order')).result.record;
  await purchasingCommand(db.pool,f.ctx,'order','update',f.orderInput(second),'purchase-guard-reassociate',order.id,1);
  const before=await purchasingManifest(db.pool,f.ctx);
  const history:any=await purchasingRead(db.pool,f.ctx,'order','versions',{id:order.id});
  assert.equal(history.records[0].snapshot.jobId,first.id);assert.equal(history.records[1].snapshot.jobId,second.id);
  const jobOnly={...f.ctx,grants:['jobs:read','jobs:update']};
  for(const job of [first,second]){
   const count=async()=>Number((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*) AS n FROM roof_ops.audit_event WHERE object_id=$1',[job.id]))).rows[0].n);
   const n=await count();await assert.rejects(editRecord(db.pool,jobOnly,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}),expected);
   assert.equal(await count(),n);assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT revision FROM roof_ops.job WHERE id=$1',[job.id]))).rows[0].revision,1);
  }
  // Test-only inconsistent historic JSON exercises the independent source.job.id
  // path; restore the original immutable snapshot before integrity verification.
  const sourceOnly=await f.job('PURCHASE-GUARD-SOURCE-ONLY');
  const prior=(await withScope(db.owner,f.ctx,c=>c.query('SELECT id,snapshot FROM roof_ops.purchase_version WHERE record_id=$1 AND number=1',[order.id]))).rows[0];
  try{
   const changed=structuredClone(prior.snapshot);delete changed.jobId;changed.source.job.id=sourceOnly.id.toUpperCase();
   await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.purchase_version SET snapshot=$2 WHERE id=$1',[prior.id,changed]));
   await assert.rejects(editRecord(db.pool,jobOnly,{kind:'jobs',id:sourceOnly.id,expectedRevision:1,payload:{branchId:branchA2Id}}),expected);
  }finally{await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.purchase_version SET snapshot=$2 WHERE id=$1',[prior.id,prior.snapshot]));}
  assert.deepEqual(await purchasingManifest(db.pool,f.ctx),before);
  await assert.rejects(editRecord(db.pool,tenantBWriter,{kind:'jobs',id:first.id,expectedRevision:1,payload:{branchId:tenantBWriter.branchIds[0]}}),{code:'NOT_FOUND'});
  const same=await editRecord(db.pool,f.ctx,{kind:'jobs',id:first.id,expectedRevision:1,payload:{branchId:branchAId.toUpperCase(),name:'Same branch edit'}});assert.equal(same.record.branchId,branchAId);
  const other=await f.job('PURCHASE-GUARD-UNRELATED'),moved=await editRecord(db.pool,f.ctx,{kind:'jobs',id:other.id,expectedRevision:1,payload:{branchId:branchA2Id}});assert.equal(moved.record.branchId,branchA2Id);
  const replay=await purchasingCommand(db.pool,f.ctx,'order','create',f.orderInput(first),'purchase-guard-order');assert.equal(replay.replayed,true);assert.equal(replay.result.record.id,order.id);
 }finally{await db.close();}
});

test('order capture and branch transfer serialize in both lock acquisition orders',async()=>{
 for(const first of ['order','transfer']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl,orderPool=new Pool({connectionString:url,max:1}),movePool=new Pool({connectionString:url,max:1});
  const blocker=await db.owner.connect();let locked=false;
  try{
   const f=await fixture(db),job=await f.job('PURCHASE-GUARD-RACE');
   const orderPid=(await orderPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,movePid=(await movePool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await blocker.query('BEGIN');await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);await blocker.query('SELECT id FROM roof_ops.job WHERE id=$1 FOR UPDATE',[job.id]);locked=true;
   const startOrder=()=>purchasingCommand(orderPool,f.ctx,'order','create',f.orderInput(job),'purchase-guard-race-order').then(value=>({value}),(error:any)=>({error}));
   const startMove=()=>editRecord(movePool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}).then(value=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+10000;let observed:any;while(Date.now()<deadline){observed=(await db.owner.query('SELECT locktype,granted FROM pg_locks WHERE pid=$1 AND NOT granted',[pid])).rows;if(observed.length)return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected row lock wait: '+JSON.stringify(observed));}
   let order:Promise<any>,move:Promise<any>;
   if(first==='order'){order=startOrder();await waiting(orderPid);move=startMove();await waiting(movePid);}else{move=startMove();await waiting(movePid);order=startOrder();await waiting(orderPid);}
   await blocker.query('COMMIT');locked=false;
   const [created,moved]=await Promise.all([order,move]);
   if(first==='order'){assert.equal(created.error,undefined);assert.equal(moved.error?.code,'JOB_BRANCH_EVIDENCE_LOCKED');assert.equal(created.value.result.record.branchId,branchAId);assert.equal((await purchasingManifest(db.pool,f.ctx)).records.length,2);}
   else{assert.equal(moved.error,undefined);assert.equal(moved.value.record.branchId,branchA2Id);assert.equal(created.error?.code,'SOURCE_CONFLICT');assert.equal((await purchasingManifest(db.pool,f.ctx)).records.length,1);}
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await orderPool.end();await movePool.end();await db.close();}
 }
});
