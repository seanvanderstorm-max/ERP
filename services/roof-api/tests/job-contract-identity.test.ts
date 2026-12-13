import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {branchA2Id} from './helpers/principals.js';
import {contractFixture,acceptance,newJob} from './helpers/contract-fixture.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {contractCommand,contractManifest} from '../src/contracts/service.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';

async function alternatives(db:any,ctx:any,customerId:string){
 const otherProperty=(await createRecord(db.pool,ctx,{kind:'properties',key:'identity-guard-other-property',payload:{customerId,addressLine1:'Other synthetic property',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const otherCustomer=(await createRecord(db.pool,ctx,{kind:'customers',key:'identity-guard-other-customer',payload:{displayName:'Other synthetic customer'}})).result.record;
 const customerProperty=(await createRecord(db.pool,ctx,{kind:'properties',key:'identity-guard-customer-property',payload:{customerId:otherCustomer.id,addressLine1:'Other synthetic customer property',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 return {otherProperty,otherCustomer,customerProperty};
}

test('converted identity gives a clear conflict and the database foreign key remains the backstop',async()=>{
 const db=await setupDatabase();try{
  const f=await contractFixture(db),ctx={...f.ctx,branchIds:[...f.ctx.branchIds,branchA2Id]},r=(await f.record()).result.record;
  await contractCommand(db.pool,f.reviewer,'accept',acceptance(r),'identity-guard-accept',r.id,1,f.contractOptions);
  const {job}=(await contractCommand(db.pool,f.ctx,'convert',newJob('IDENTITY-GUARD'),'identity-guard-convert',r.id,2,f.contractOptions)).result;
  const {otherProperty,otherCustomer,customerProperty}=await alternatives(db,ctx,job.customerId);
  const auditBefore=(await withScope(db.pool,ctx,c=>c.query("SELECT count(*)::int n FROM roof_ops.audit_event WHERE object_kind='jobs' AND object_id=$1",[job.id]))).rows[0].n;
  const manifest=await contractManifest(db.pool,ctx);
  for(const payload of [{branchId:branchA2Id},{propertyId:otherProperty.id},{customerId:otherCustomer.id,propertyId:customerProperty.id}])await assert.rejects(editRecord(db.pool,ctx,{kind:'jobs',id:job.id,expectedRevision:job.revision,payload}),{code:'JOB_IDENTITY_RETAINED',status:409,message:'This job cannot change identity while retained records depend on it.'});
  await assert.rejects(editRecord(db.pool,ctx,{kind:'jobs',id:job.id,expectedRevision:job.revision+1,payload:{propertyId:otherProperty.id}}),{code:'REVISION_CONFLICT',status:409});
  await assert.rejects(editRecord(db.pool,{...ctx,branchIds:[branchA2Id]},{kind:'jobs',id:job.id,expectedRevision:job.revision,payload:{propertyId:otherProperty.id}}),{code:'NOT_FOUND',status:404});
  // Bypass the API only in this isolated owner fixture to demonstrate the existing composite FK.
  await assert.rejects(withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.job SET property_id=$1 WHERE id=$2',[otherProperty.id,job.id])),(e:any)=>e.code==='23503');
  assert.equal((await withScope(db.pool,ctx,c=>c.query("SELECT count(*)::int n FROM roof_ops.audit_event WHERE object_kind='jobs' AND object_id=$1",[job.id]))).rows[0].n,auditBefore);
  assert.deepEqual(await contractManifest(db.pool,ctx),manifest);
  const updated=await editRecord(db.pool,ctx,{kind:'jobs',id:job.id,expectedRevision:job.revision,payload:{branchId:String(job.branchId).toUpperCase(),customerId:job.customerId,propertyId:job.propertyId,name:'Allowed operational edit'}});
  assert.equal(updated.record.name,'Allowed operational edit');assert.equal((await contractManifest(db.pool,ctx)).conversions.length,1);
 }finally{await db.close();}
});

test('existing job conversion and identity edit serialize in both orders',async()=>{
 for(const first of ['convert','edit']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl;
  const convertPool=new Pool({connectionString:url,max:1}),editPool=new Pool({connectionString:url,max:1}),blocker=await db.owner.connect();let locked=false;
  try{
   const f=await contractFixture(db),r=(await f.record()).result.record;await contractCommand(db.pool,f.reviewer,'accept',acceptance(r),'identity-race-accept',r.id,1,f.contractOptions);
   const job=(await createRecord(db.pool,f.ctx,{kind:'jobs',key:'identity-race-job',payload:{number:'IDENTITY-RACE',name:'Synthetic draft',branchId:r.branchId,customerId:r.customerId,propertyId:r.propertyId,state:'draft'}})).result.record;
   const {otherProperty}=await alternatives(db,f.ctx,String(job.customerId));
   const input={method:'link',jobNumber:null,jobName:null,jobId:job.id,jobRevision:job.revision,reason:'Reviewed compatible draft',acknowledgeSynthetic:true};
   const convertPid=(await convertPool.query('SELECT pg_backend_pid() pid')).rows[0].pid,editPid=(await editPool.query('SELECT pg_backend_pid() pid')).rows[0].pid;
   await blocker.query('BEGIN');locked=true;await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);const blocked=await blocker.query('SELECT id FROM roof_ops.job WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 FOR UPDATE',[f.ctx.tenantId,f.ctx.entityId,job.id]);assert.equal(blocked.rowCount,1);
   const startConvert=()=>contractCommand(convertPool,f.ctx,'convert',input,'identity-race-convert',r.id,2,f.contractOptions).then((value:any)=>({value}),(error:any)=>({error}));
   const startEdit=()=>editRecord(editPool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:job.revision,payload:{propertyId:otherProperty.id}}).then((value:any)=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+15000;while(Date.now()<deadline){const q=await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) AS waiting',[pid]);if(q.rows[0].waiting)return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected operation to wait for the job row lock');}
   let conversion:Promise<any>,edit:Promise<any>;
   if(first==='convert'){conversion=startConvert();await waiting(convertPid);edit=startEdit();await waiting(editPid);}
   else{edit=startEdit();await waiting(editPid);conversion=startConvert();await waiting(convertPid);}
   await blocker.query('COMMIT');locked=false;const [converted,edited]=await Promise.all([conversion,edit]);
   if(first==='convert'){assert.equal(converted.error,undefined);assert.equal(edited.error?.code,'JOB_IDENTITY_RETAINED');assert.equal((await contractManifest(db.pool,f.ctx)).conversions.length,1);}
   else{assert.equal(edited.error,undefined);assert.equal(converted.error?.code,'JOB_REVISION_CONFLICT');assert.equal((await contractManifest(db.pool,f.ctx)).conversions.length,0);}
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await convertPool.end();await editPool.end();await db.close();}
 }
});

