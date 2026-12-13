import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {completionCommand} from '../src/completion/service.js';
import {completionManifest} from '../src/completion/manifest.js';
import {costCommand} from '../src/job-costs/service.js';
import {costManifest} from '../src/job-costs/manifest.js';
import {handoffCommand} from '../src/handoff/service.js';
import {handoffManifest} from '../src/handoff/manifest.js';
import {purchasingCommand} from '../src/purchasing/service.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';

type Family='completion'|'cost'|'handoff';
const closeout={title:'Standalone closeout',progressIds:[],criteria:[],exceptions:[],documents:[],notes:''};
const policy={title:'Standalone policy',authority:'Explicit synthetic authority',effectiveFrom:'2026-10-01',currency:'USD',tolerances:{quantity:[],baseCents:'0',taxCents:'0',freightCents:'0',discountCents:'0'},documents:[]};
const vendor={name:'Synthetic vendor',contact:'',email:'',phone:'',address:'Test address',terms:'Net 30',state:'active'};
async function fixture(db:any){
 const branchIds=[branchAId,branchA2Id],grants=[...operatingGrants];
 const member=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'standalone-operational-branch',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds,grants,operator:'synthetic-test',reason:'Isolated operational branch dependency tests'});
 const ctx={...tenantAWriter,subject:member.id,branchIds,grants};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'operational-guard-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'operational-guard-property',payload:{customerId:customer.id,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const supplier=(await purchasingCommand(db.pool,ctx,'vendor','create',{branchId:branchAId,vendor},'operational-guard-vendor')).result.record;
 async function job(key:string){return (await createRecord(db.pool,ctx,{kind:'jobs',key,payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:key,name:'Standalone synthetic job',state:'draft'}})).result.record;}
 const cost={title:'Standalone cost source',vendorId:supplier.id,reference:'SOURCE',evidenceKind:'expense',accountingDate:'2026-10-01',currency:'USD',issueId:null,lines:[],operationalRefs:[],reconciliation:'',documents:[]};
 return {ctx,job,cost};
}
async function create(pool:Pool,ctx:any,kind:Family,jobId:string,key:string,cost:any){
 if(kind==='completion')return completionCommand(pool,ctx,'create',{kind:'closeout',jobId,data:closeout},key);
 if(kind==='cost')return costCommand(pool,ctx,'create',{kind:'source',jobId,data:cost},key);
 return handoffCommand(pool,ctx,'create',{kind:'policy',jobId,data:policy},key);
}
async function voidRecord(pool:Pool,ctx:any,kind:Family,id:string,key:string){
 if(kind==='completion')return completionCommand(pool,ctx,'void',{reason:'Retain historical draft'},key,id,1);
 if(kind==='cost')return costCommand(pool,ctx,'void',{reason:'Retain historical draft'},key,id,1);
 return handoffCommand(pool,ctx,'void',{reason:'Retain historical draft'},key,id,1);
}
async function manifest(pool:Pool,ctx:any,kind:Family){
 if(kind==='completion')return completionManifest(pool,ctx);
 if(kind==='cost')return costManifest(pool,ctx);
 return handoffManifest(pool,ctx);
}
const expected={code:'JOB_BRANCH_EVIDENCE_LOCKED',status:409,message:'This job cannot change branches while retained records depend on it.'};

test('standalone completion, cost and handoff records preserve job branch even after void',async()=>{
 const db=await setupDatabase();try{
  const f=await fixture(db);
  for(const kind of ['completion','cost','handoff'] as const){
   const job=await f.job('OP-GUARD-'+kind),r=(await create(db.pool,f.ctx,kind,job.id,'op-guard-'+kind,f.cost)).result.record;
   await voidRecord(db.pool,f.ctx,kind,r.id,'op-guard-void-'+kind);
   const before=await manifest(db.pool,f.ctx,kind), audit=async()=>Number((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*) AS n FROM roof_ops.audit_event WHERE object_id=$1',[job.id]))).rows[0].n),n=await audit();
   const jobOnly={...f.ctx,grants:['jobs:read','jobs:update']};
   await assert.rejects(editRecord(db.pool,jobOnly,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}),expected);
   assert.equal(await audit(),n);assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT revision FROM roof_ops.job WHERE id=$1',[job.id]))).rows[0].revision,1);
   assert.deepEqual(await manifest(db.pool,f.ctx,kind),before);
   await assert.rejects(editRecord(db.pool,tenantBWriter,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:tenantBWriter.branchIds[0]}}),{code:'NOT_FOUND'});
   const same=await editRecord(db.pool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchAId.toUpperCase(),name:'Same-branch edit'}});assert.equal(same.record.branchId,branchAId);
  }
  const other=await f.job('OP-GUARD-UNREFERENCED'),moved=await editRecord(db.pool,f.ctx,{kind:'jobs',id:other.id,expectedRevision:1,payload:{branchId:branchA2Id}});assert.equal(moved.record.branchId,branchA2Id);
 }finally{await db.close();}
});

test('operational capture and job transfer serialize in both orders',async()=>{
 for(const kind of ['completion','cost','handoff'] as const)for(const first of ['record','transfer']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl,recordPool=new Pool({connectionString:url,max:1}),movePool=new Pool({connectionString:url,max:1}),blocker=await db.owner.connect();let locked=false;
  try{
   const f=await fixture(db),job=await f.job('OP-RACE-'+kind),recordPid=(await recordPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,movePid=(await movePool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await blocker.query('BEGIN');await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',f.ctx.tenantId,f.ctx.entityId])]);locked=true;
   const startRecord=()=>create(recordPool,f.ctx,kind,job.id,'op-race-'+kind,f.cost).then(value=>({value}),(error:any)=>({error}));
   const startMove=()=>editRecord(movePool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}}).then(value=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+10000;while(Date.now()<deadline){const r=(await db.owner.query('SELECT locktype FROM pg_locks WHERE pid=$1 AND NOT granted',[pid])).rows;if(r.some((x:any)=>x.locktype==='advisory'))return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected advisory wait');}
   let record:Promise<any>,move:Promise<any>;if(first==='record'){record=startRecord();await waiting(recordPid);move=startMove();await waiting(movePid);}else{move=startMove();await waiting(movePid);record=startRecord();await waiting(recordPid);}
   await blocker.query('COMMIT');locked=false;const [created,moved]=await Promise.all([record,move]);
   if(first==='record'){assert.equal(created.error,undefined);assert.equal(created.value.result.record.branchId,branchAId);assert.equal(moved.error?.code,'JOB_BRANCH_EVIDENCE_LOCKED');await manifest(db.pool,f.ctx,kind);}
   else{assert.equal(moved.error,undefined);assert.equal(moved.value.record.branchId,branchA2Id);if(kind==='cost')assert.equal(created.error?.code,'COST_VENDOR_SCOPE');else{assert.equal(created.error,undefined);assert.equal(created.value.result.record.branchId,branchA2Id);await manifest(db.pool,f.ctx,kind);}}
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await recordPool.end();await movePool.end();await db.close();}
 }
});
