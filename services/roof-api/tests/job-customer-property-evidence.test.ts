import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {completedEstimateSource} from './helpers/estimate-data.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {receiptPng} from './helpers/material-receipt-fixture.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {uploadDocument,retireDocument} from '../src/documents/service.js';
import {estimateCommand} from '../src/estimates/service.js';
import {purchasingCommand,purchasingManifest} from '../src/purchasing/service.js';
import {productionCommand} from '../src/production/service.js';
import {productionManifest} from '../src/production/manifest.js';
import {completionCommand} from '../src/completion/service.js';
import {completionManifest} from '../src/completion/manifest.js';
import {costCommand} from '../src/job-costs/service.js';
import {costManifest} from '../src/job-costs/manifest.js';
import {handoffCommand} from '../src/handoff/service.js';
import {handoffManifest} from '../src/handoff/manifest.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';

const expected={code:'JOB_IDENTITY_RETAINED',status:409,message:'This job cannot change identity while retained records depend on it.'};
const vendor={name:'Synthetic supplier',contact:'',email:'',phone:'',address:'Synthetic warehouse',terms:'Net 30',state:'active'};
const terms={title:'Roof materials',destination:'20 Synthetic Inspection Lane, Austin TX 78701',neededBy:'2026-11-01',lineKeys:['roof'],taxCents:'9075',chargeCents:'2500',chargeReason:'Synthetic tax and delivery assumptions'};
const closeout={title:'Standalone closeout',progressIds:[],criteria:[],exceptions:[],documents:[],notes:''};
const policy={title:'Standalone policy',authority:'Synthetic authority',effectiveFrom:'2026-10-01',currency:'USD',tolerances:{quantity:[],baseCents:'0',taxCents:'0',freightCents:'0',discountCents:'0'},documents:[]};
const plan={title:'Standalone production',crewId:null,capacity:1,timeZone:'America/Chicago',intervals:[{start:'2026-11-02T14:00:00.000Z',end:'2026-11-02T22:00:00.000Z'}],workPackages:[{key:'roof',title:'Roof work',skills:[],notes:''}],scopeEvidence:null,materials:[],documents:[],prerequisites:[],overrides:[],cancelRequested:false,notes:''};

async function identityFixture(db:any){
 const branchIds=[branchAId,branchA2Id],grants=[...operatingGrants];
 const member=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'customer-property-guard',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds,grants,operator:'synthetic-test',reason:'Isolated retained identity test'});
 const ctx={...tenantAWriter,subject:member.id,branchIds,grants};
 async function customer(key:string){return (await createRecord(db.pool,ctx,{kind:'customers',key,payload:{displayName:key}})).result.record;}
 async function property(key:string,customerId:string){return (await createRecord(db.pool,ctx,{kind:'properties',key,payload:{customerId,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;}
 const owner=await customer('ID-OWNER'),otherOwner=await customer('ID-OTHER-OWNER'),address=await property('ID-ADDRESS',owner.id),otherAddress=await property('ID-OTHER-ADDRESS',owner.id),otherOwnerAddress=await property('ID-OTHER-OWNER-ADDRESS',otherOwner.id);
 async function job(key:string){return (await createRecord(db.pool,ctx,{kind:'jobs',key,payload:{branchId:branchAId,customerId:owner.id,propertyId:address.id,number:key,name:'Synthetic identity job',state:'draft'}})).result.record;}
 return {ctx,owner,otherOwner,address,otherAddress,otherOwnerAddress,job};
}
async function assertBlocked(db:any,f:any,job:any){
 const jobOnly={...f.ctx,grants:['jobs:read','jobs:update']};
 const audit=async()=>Number((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*) AS n FROM roof_ops.audit_event WHERE object_id=$1',[job.id]))).rows[0].n),n=await audit();
 for(const payload of [{propertyId:f.otherAddress.id},{customerId:f.otherOwner.id,propertyId:f.otherOwnerAddress.id}]){
  await assert.rejects(editRecord(db.pool,jobOnly,{kind:'jobs',id:job.id,expectedRevision:job.revision,payload}),expected);
  assert.equal(await audit(),n);const after=(await withScope(db.pool,f.ctx,c=>c.query('SELECT revision,customer_id,property_id FROM roof_ops.job WHERE id=$1',[job.id]))).rows[0];assert.equal(after.revision,job.revision);assert.equal(after.customer_id,job.customerId);assert.equal(after.property_id,job.propertyId);
 }
}

test('quarantined and retired job documents retain customer/property identity',async()=>{
 const db=await setupDatabase();try{
  const f=await identityFixture(db);
  for(const retired of [false,true]){
   const job=await f.job('ID-DOCUMENT-'+retired),file=(await uploadDocument(db.pool,f.ctx,{jobId:job.id,key:'id-document-'+retired,filename:'private.png',mediaType:'image/png',bytes:receiptPng})).result;
   assert.equal(file.version.scanState,'quarantined');if(retired)await retireDocument(db.pool,f.ctx,job.id,file.document.id,1);
   const before=(await withScope(db.pool,f.ctx,c=>c.query('SELECT id,revision,retired_at FROM roof_ops.document WHERE id=$1',[file.document.id]))).rows;
   await assertBlocked(db,f,job);assert.deepEqual((await withScope(db.pool,f.ctx,c=>c.query('SELECT id,revision,retired_at FROM roof_ops.document WHERE id=$1',[file.document.id]))).rows,before);
   await assert.rejects(editRecord(db.pool,tenantBWriter,{kind:'jobs',id:job.id,expectedRevision:1,payload:{customerId:f.otherOwner.id,propertyId:f.otherOwnerAddress.id}}),{code:'NOT_FOUND'});
   const same=await editRecord(db.pool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{customerId:f.owner.id.toUpperCase(),propertyId:f.address.id.toUpperCase(),name:'Same identity edit'}});assert.equal(same.record.revision,2);
  }
  const free=await f.job('ID-FREE'),changed=await editRecord(db.pool,f.ctx,{kind:'jobs',id:free.id,expectedRevision:1,payload:{customerId:f.otherOwner.id,propertyId:f.otherOwnerAddress.id}});assert.equal(changed.record.customerId,f.otherOwner.id);
 }finally{await db.close();}
});

test('standalone completion, cost, handoff and production retain customer/property identity',async()=>{
 const db=await setupDatabase();try{
  const f=await identityFixture(db),supplier=(await purchasingCommand(db.pool,f.ctx,'vendor','create',{branchId:branchAId,vendor},'id-operational-vendor')).result.record;
  const cost={title:'Standalone cost',vendorId:supplier.id,reference:'SOURCE',evidenceKind:'expense',accountingDate:'2026-10-01',currency:'USD',issueId:null,lines:[],operationalRefs:[],reconciliation:'',documents:[]};
  for(const kind of ['completion','cost','handoff','production'] as const){
   const job=await f.job('ID-OPERATION-'+kind);
   if(kind==='completion')await completionCommand(db.pool,f.ctx,'create',{kind:'closeout',jobId:job.id,data:closeout},'id-op-'+kind);
   if(kind==='cost')await costCommand(db.pool,f.ctx,'create',{kind:'source',jobId:job.id,data:cost},'id-op-'+kind);
   if(kind==='handoff')await handoffCommand(db.pool,f.ctx,'create',{kind:'policy',jobId:job.id,data:policy},'id-op-'+kind);
   if(kind==='production')await productionCommand(db.pool,f.ctx,'create',{kind:'plan',branchId:branchAId,jobId:job.id,data:plan},'id-op-'+kind);
   const manifest=()=>kind==='completion'?completionManifest(db.pool,f.ctx):kind==='cost'?costManifest(db.pool,f.ctx):kind==='handoff'?handoffManifest(db.pool,f.ctx):productionManifest(db.pool,f.ctx);
   const before=await manifest();await assertBlocked(db,f,job);assert.deepEqual(await manifest(),before);
  }
 }finally{await db.close();}
});

test('purchase order protects current and historical job customer/property identity',async()=>{
 const db=await setupDatabase();try{
  const base=await completedEstimateSource(db),ctx={...base.ctx,branchIds:[branchAId,branchA2Id]},reviewer={...ctx,subject:'independent-purchase-reviewer'};
  const estimate=(await estimateCommand(db.pool,ctx,'create',{title:'Identity purchase source',inspectionId:base.inspection.id,sourceRevision:3,commercial:base.commercial},'id-purchase-estimate')).result.record;
  await estimateCommand(db.pool,ctx,'submit',{reason:'Ready'},'id-purchase-estimate-submit',estimate.id,1);await estimateCommand(db.pool,reviewer,'approve',{notes:'Independent review',acknowledgeLoss:false},'id-purchase-estimate-approve',estimate.id,2);
  const otherOwner=(await createRecord(db.pool,ctx,{kind:'customers',key:'id-purchase-other-owner',payload:{displayName:'Other synthetic customer'}})).result.record;
  async function property(key:string,customerId:string){return (await createRecord(db.pool,ctx,{kind:'properties',key,payload:{customerId,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;}
  const otherAddress=await property('id-purchase-other-address',base.customer.id),otherOwnerAddress=await property('id-purchase-other-owner-address',otherOwner.id),supplier=(await purchasingCommand(db.pool,ctx,'vendor','create',{branchId:branchAId,vendor:{...vendor,email:'vendor@example.invalid'}},'id-purchase-vendor')).result.record;
  async function job(key:string){return (await createRecord(db.pool,ctx,{kind:'jobs',key,payload:{branchId:branchAId,customerId:base.customer.id,propertyId:base.property.id,number:key,name:'Synthetic purchasing job'}})).result.record;}
  const first=await job('ID-PURCHASE-FIRST'),second=await job('ID-PURCHASE-SECOND'),input=(j:any)=>({jobId:j.id,jobRevision:j.revision,vendorId:supplier.id,vendorRevision:1,estimateId:estimate.id,sourceRevision:3,terms});
  const order=(await purchasingCommand(db.pool,ctx,'order','create',input(first),'id-purchase-order')).result.record;await purchasingCommand(db.pool,ctx,'order','update',input(second),'id-purchase-reassociate',order.id,1);
  const before=await purchasingManifest(db.pool,ctx),f={ctx,otherAddress,otherOwner,otherOwnerAddress};for(const j of [first,second])await assertBlocked(db,f,j);assert.deepEqual(await purchasingManifest(db.pool,ctx),before);
 }finally{await db.close();}
});

test('document upload and property change serialize in either order',async()=>{
 for(const first of ['upload','edit']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl,uploadPool=new Pool({connectionString:url,max:1}),editPool=new Pool({connectionString:url,max:1}),blocker=await db.owner.connect();let locked=false;
  try{
   const f=await identityFixture(db),job=await f.job('ID-DOCUMENT-RACE'),uploadPid=(await uploadPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,editPid=(await editPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await blocker.query('BEGIN');await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);await blocker.query('SELECT id FROM roof_ops.job WHERE id=$1 FOR UPDATE',[job.id]);locked=true;
   const startUpload=()=>uploadDocument(uploadPool,f.ctx,{jobId:job.id,key:'id-race-upload',filename:'private.png',mediaType:'image/png',bytes:receiptPng}).then(value=>({value}),(error:any)=>({error}));
   const startEdit=()=>editRecord(editPool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{propertyId:f.otherAddress.id}}).then(value=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+10000;while(Date.now()<deadline){const r=(await db.owner.query('SELECT locktype FROM pg_locks WHERE pid=$1 AND NOT granted',[pid])).rows;if(r.length)return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected row lock wait');}
   let upload:Promise<any>,edit:Promise<any>;if(first==='upload'){upload=startUpload();await waiting(uploadPid);edit=startEdit();await waiting(editPid);}else{edit=startEdit();await waiting(editPid);upload=startUpload();await waiting(uploadPid);}
   await blocker.query('COMMIT');locked=false;const [captured,changed]=await Promise.all([upload,edit]);assert.equal(captured.error,undefined);
   if(first==='upload')assert.equal(changed.error?.code,'JOB_IDENTITY_RETAINED');else{assert.equal(changed.error,undefined);assert.equal(changed.value.record.propertyId,f.otherAddress.id);}
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await uploadPool.end();await editPool.end();await db.close();}
 }
});

test('standalone closeout capture and property change serialize in either order',async()=>{
 for(const first of ['capture','edit']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl,capturePool=new Pool({connectionString:url,max:1}),editPool=new Pool({connectionString:url,max:1}),blocker=await db.owner.connect();let locked=false;
  try{
   const f=await identityFixture(db),job=await f.job('ID-OPERATION-RACE'),capturePid=(await capturePool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,editPid=(await editPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await blocker.query('BEGIN');await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',f.ctx.tenantId,f.ctx.entityId])]);locked=true;
   const startCapture=()=>completionCommand(capturePool,f.ctx,'create',{kind:'closeout',jobId:job.id,data:closeout},'id-operation-race').then(value=>({value}),(error:any)=>({error}));
   const startEdit=()=>editRecord(editPool,f.ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{propertyId:f.otherAddress.id}}).then(value=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+10000;while(Date.now()<deadline){const r=(await db.owner.query('SELECT locktype FROM pg_locks WHERE pid=$1 AND NOT granted',[pid])).rows;if(r.some((x:any)=>x.locktype==='advisory'))return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected scheduler lock wait');}
   let capture:Promise<any>,edit:Promise<any>;if(first==='capture'){capture=startCapture();await waiting(capturePid);edit=startEdit();await waiting(editPid);}else{edit=startEdit();await waiting(editPid);capture=startCapture();await waiting(capturePid);}
   await blocker.query('COMMIT');locked=false;const [captured,changed]=await Promise.all([capture,edit]);assert.equal(captured.error,undefined);
   if(first==='capture'){assert.equal(changed.error?.code,'JOB_IDENTITY_RETAINED');assert.equal(captured.value.result.record.packet.job.propertyId,f.address.id);}
   else{assert.equal(changed.error,undefined);assert.equal(captured.value.result.record.packet.job.propertyId,f.otherAddress.id);}
   await completionManifest(db.pool,f.ctx);
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await capturePool.end();await editPool.end();await db.close();}
 }
});

test('purchase capture and property change serialize in either order',async()=>{
 for(const first of ['capture','edit']){
  const db=await setupDatabase(),url=databaseEnvironment().databaseUrl,capturePool=new Pool({connectionString:url,max:1}),editPool=new Pool({connectionString:url,max:1}),blocker=await db.owner.connect();let locked=false;
  try{
   const f=await completedEstimateSource(db),ctx={...f.ctx,branchIds:[branchAId,branchA2Id]},reviewer={...ctx,subject:'independent-purchase-reviewer'};
   const estimate=(await estimateCommand(db.pool,ctx,'create',{title:'Identity race estimate',inspectionId:f.inspection.id,sourceRevision:3,commercial:f.commercial},'id-race-estimate')).result.record;
   await estimateCommand(db.pool,ctx,'submit',{reason:'Ready'},'id-race-estimate-submit',estimate.id,1);await estimateCommand(db.pool,reviewer,'approve',{notes:'Independent review',acknowledgeLoss:false},'id-race-estimate-approve',estimate.id,2);
   const alternate=(await createRecord(db.pool,ctx,{kind:'properties',key:'id-race-property',payload:{customerId:f.customer.id,addressLine1:'10 Different Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
   const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'id-purchase-race-job',payload:{branchId:branchAId,customerId:f.customer.id,propertyId:f.property.id,number:'ID-PURCHASE-RACE',name:'Synthetic purchasing job'}})).result.record;
   const supplier=(await purchasingCommand(db.pool,ctx,'vendor','create',{branchId:branchAId,vendor:{...vendor,email:'vendor@example.invalid'}},'id-race-vendor')).result.record;
   const input={jobId:job.id,jobRevision:1,vendorId:supplier.id,vendorRevision:1,estimateId:estimate.id,sourceRevision:3,terms};
   const capturePid=(await capturePool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,editPid=(await editPool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await blocker.query('BEGIN');await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);await blocker.query('SELECT id FROM roof_ops.job WHERE id=$1 FOR UPDATE',[job.id]);locked=true;
   const startCapture=()=>purchasingCommand(capturePool,ctx,'order','create',input,'id-purchase-race').then(value=>({value}),(error:any)=>({error}));
   const startEdit=()=>editRecord(editPool,ctx,{kind:'jobs',id:job.id,expectedRevision:1,payload:{propertyId:alternate.id}}).then(value=>({value}),(error:any)=>({error}));
   async function waiting(pid:number){const deadline=Date.now()+10000;while(Date.now()<deadline){const r=(await db.owner.query('SELECT locktype FROM pg_locks WHERE pid=$1 AND NOT granted',[pid])).rows;if(r.length)return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Expected job row lock wait');}
   let capture:Promise<any>,edit:Promise<any>;if(first==='capture'){capture=startCapture();await waiting(capturePid);edit=startEdit();await waiting(editPid);}else{edit=startEdit();await waiting(editPid);capture=startCapture();await waiting(capturePid);}
   await blocker.query('COMMIT');locked=false;const [captured,changed]=await Promise.all([capture,edit]);
   if(first==='capture'){assert.equal(captured.error,undefined);assert.equal(changed.error?.code,'JOB_IDENTITY_RETAINED');assert.equal(captured.value.result.record.source.job.propertyId,f.property.id);}
   else{assert.equal(changed.error,undefined);assert.equal(captured.error?.code,'SOURCE_CONFLICT');assert.equal(changed.value.record.propertyId,alternate.id);}
   await purchasingManifest(db.pool,ctx);
  }finally{if(locked)await blocker.query('ROLLBACK');blocker.release();await capturePool.end();await editPool.end();await db.close();}
 }
});

