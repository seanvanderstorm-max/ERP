import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {productionCommand,productionRead} from '../src/production/service.js';
import {productionManifest} from '../src/production/manifest.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';

// A real standalone draft plan: no contract, takeoff, purchase or bank history.
const planData={title:'Synthetic standalone plan',crewId:null,capacity:1,timeZone:'America/Chicago',
 intervals:[{start:'2026-11-02T14:00:00.000Z',end:'2026-11-02T22:00:00.000Z'}],
 workPackages:[{key:'roof',title:'Roof work',skills:[],notes:''}],scopeEvidence:null,
 materials:[],documents:[],prerequisites:[],overrides:[],cancelRequested:false,notes:''};

async function fixture(db:any){
 const branchIds=[branchAId,branchA2Id],grants=[...operatingGrants];
 const member=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'standalone-production-branch',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds,grants,operator:'synthetic-test',reason:'Isolated branch transfer guard tests'});
 const ctx={...tenantAWriter,subject:member.id,branchIds,grants};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'production-guard-customer',payload:{displayName:'Synthetic production customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'production-guard-property',payload:{customerId:customer.id,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 async function job(key:string){return (await createRecord(db.pool,ctx,{kind:'jobs',key,payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:key,name:'Synthetic standalone job',state:'draft'}})).result.record;}
 return {ctx,customer,property,job};
}

test('a standalone retained plan prevents moving its job while ordinary edits remain available',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),job=await f.job('production-guard-job');
  const plan=(await productionCommand(db.pool,f.ctx,'create',{kind:'plan',branchId:branchAId,jobId:job.id,data:planData},'production-guard-plan')).result.record;
  const before=await productionManifest(db.pool,f.ctx);
  const auditCount=async()=>Number((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*) AS n FROM roof_ops.audit_event WHERE object_id=$1',[job.id]))).rows[0].n);
  const n=await auditCount(),jobOnly={...f.ctx,grants:['jobs:read','jobs:update']};
  await assert.rejects(editRecord(db.pool,jobOnly,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}),{code:'JOB_BRANCH_EVIDENCE_LOCKED',status:409,message:'This job cannot change branches while retained records depend on it.'});
  assert.equal(await auditCount(),n);assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT revision FROM roof_ops.job WHERE id=$1',[job.id]))).rows[0].revision,1);
  assert.deepEqual(await productionManifest(db.pool,f.ctx),before);
  await assert.rejects(editRecord(db.pool,tenantBWriter,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:tenantBWriter.branchIds[0]}}),{code:'NOT_FOUND'});
  const same=await editRecord(db.pool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchAId.toUpperCase(),name:'Same-branch update'}});
  assert.equal(same.record.revision,2);assert.equal(same.record.branchId,branchAId);
  await productionCommand(db.pool,f.ctx,'update',{data:{...planData,notes:'Still editable'}},'production-guard-update',plan.id,1);
  const current:any=await productionRead(db.pool,f.ctx,'get',{id:plan.id});assert.equal(current.revision,2);
  const other=await f.job('production-unreferenced');const moved=await editRecord(db.pool,f.ctx,{kind:'jobs',id:other.id,expectedRevision:1,payload:{branchId:branchA2Id}});assert.equal(moved.record.branchId,branchA2Id);
 }finally{await db.close();}
});

test('production plan creation and branch transfer serialize in either order',async()=>{
 for(const first of ['plan','transfer']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl,planPool=new Pool({connectionString:url,max:1}),transferPool=new Pool({connectionString:url,max:1});
  const blocker=await db.owner.connect();let locked=false;
  try{
   const f=await fixture(db),job=await f.job('production-race-job');
   const planPid=(await planPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,transferPid=(await transferPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await blocker.query('BEGIN');await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',f.ctx.tenantId,f.ctx.entityId])]);locked=true;
   const startPlan=()=>productionCommand(planPool,f.ctx,'create',{kind:'plan',branchId:branchAId,jobId:job.id,data:planData},'production-race-plan').then(value=>({value}),(error:any)=>({error}));
   const startMove=()=>editRecord(transferPool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}).then(value=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+10000;let observed:any;while(Date.now()<deadline){observed=(await db.owner.query('SELECT locktype,granted FROM pg_locks WHERE pid=$1 AND NOT granted',[pid])).rows;if(observed.some((r:any)=>r.locktype==='advisory'))return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected advisory lock wait: '+JSON.stringify(observed));}
   let plan:Promise<any>,move:Promise<any>;
   if(first==='plan'){plan=startPlan();await waiting(planPid);move=startMove();await waiting(transferPid);}else{move=startMove();await waiting(transferPid);plan=startPlan();await waiting(planPid);}
   await blocker.query('COMMIT');locked=false;const [created,moved]=await Promise.all([plan,move]);
   if(first==='plan'){assert.equal(created.error,undefined);assert.equal(moved.error?.code,'JOB_BRANCH_EVIDENCE_LOCKED');assert.equal(created.value.result.record.branchId,branchAId);await productionManifest(db.pool,f.ctx);}
   else{assert.equal(moved.error,undefined);assert.equal(moved.value.record.branchId,branchA2Id);assert.equal(created.error?.code,'JOB_SCOPE');}
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await planPool.end();await transferPool.end();await db.close();}
 }
});

test('a branch move made before this safeguard leaves its original plan visible but needs separate correction',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db),job=await f.job('production-legacy-move');
  const plan=(await productionCommand(db.pool,f.ctx,'create',{kind:'plan',branchId:branchAId,jobId:job.id,data:planData},'production-legacy-plan')).result.record;
  // Simulate only a pre-guard move through the marked synthetic owner connection.
  const moved=await withScope(db.owner,f.ctx,c=>c.query('UPDATE roof_ops.job SET branch_id=$1,revision=revision+1 WHERE id=$2 AND revision=1 RETURNING id',[branchA2Id,job.id]));assert.equal(moved.rowCount,1);
  await assert.rejects(productionCommand(db.pool,f.ctx,'update',{data:planData},'production-legacy-update',plan.id,1),{code:'JOB_SCOPE'});
  assert.equal((await productionRead(db.pool,f.ctx,'get',{id:plan.id})).branchId,branchAId);
  await assert.rejects(productionRead(db.pool,{...f.ctx,branchIds:[branchA2Id]},'get',{id:plan.id}),{code:'NOT_FOUND'});
 }finally{await db.close();}
});
