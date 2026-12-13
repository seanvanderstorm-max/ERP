import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../scripts/provision-identity.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
import {claimCommand} from '../src/claims/service.js';
import {collectionObservationData} from '../src/claim-collections/data.js';
import {collectionObservationCommand,collectionObservationRead} from '../src/claim-collections/service.js';
import {createApp} from '../src/http/app.js';

const claimData={carrier:'Example carrier',claimReference:'SYNTHETIC-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
const data={title:'Mortgage endorsement',category:'mortgage_endorsement',status:'waiting',partyRole:'mortgagee',partyName:'Example lender',amountCents:'3000000',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'2027-01-01',notes:'Staff observation only.'};

async function fixture(db:any){
 const grants=[...operatingGrants,...optionalOperatingGrants],m=await provisionMembership(db.owner,{issuer:'https://collection-test.invalid',subject:'writer',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants,operator:'test',reason:'Collection observation synthetic test'});
 const ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId,branchA2Id],grants};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'collections-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'collections-property',payload:{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'collections-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'COLLECTION-TEST',name:'Synthetic job'}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},'collections-claim')).result.record;
 return {ctx,job,claim,input:{claimId:claim.id,claimRevision:claim.revision,data}};
}

test('reported amounts, stages and dates are explicit and cannot imply posting',()=>{
 assert.equal(operatingGrants.includes('claim-collections:read' as never),false,'new sensitive permissions must not be assigned by default');
 assert.equal(operatingGrants.includes('claim-collections:export' as never),false,'export must not be assigned by default');
 assert.deepEqual([...optionalOperatingGrants],['claim-collections:read','claim-collections:write','claim-collections:export']);
 assert.equal(collectionObservationData(data).amountCents,'3000000');
 assert.equal(collectionObservationData({...data,amountCents:null,fundsStage:'not_recorded'}).amountCents,null);
 for(const value of [-1,0,'01','-1','1.0','1e3','1000000000000000',undefined])assert.throws(()=>collectionObservationData({...data,amountCents:value}),{code:'INVALID_REQUEST'});
 for(const fields of [{fundsStage:'cash_available'},{fundsStage:['deposit_reported']},{status:'paid'},{partyRole:'owner'},{category:'payment'},{observedDate:'2999-01-01'},{followUpDate:'2026-02-30'},{extra:'x'}])assert.throws(()=>collectionObservationData({...data,...fields}),{code:'INVALID_REQUEST'});
});

test('claim source, immutable history, retry, concurrent correction and authorization',async()=>{
 const db=await setupDatabase(),workers=new Pool({connectionString:databaseEnvironment().databaseUrl,max:3});
 try{
  const f=await fixture(db),first=await collectionObservationCommand(db.pool,f.ctx,'create',f.input,'create'),r=first.result.record;
  assert.equal(first.result.sourceStale,false);assert.equal(r.source.claimRevision,1);assert.equal(r.data.fundsStage,'check_reported_received');
  assert.deepEqual((await collectionObservationCommand(db.pool,f.ctx,'create',f.input,'create')).result,first.result);
  await assert.rejects(collectionObservationCommand(db.pool,f.ctx,'create',{...f.input,data:{...data,amountCents:'1'}},'create'),{code:'IDEMPOTENCY_CONFLICT'});
  await claimCommand(db.pool,f.ctx,'update',{data:{...claimData,status:'under_review'}},'claim-update',f.claim.id,1);
  assert.equal((await collectionObservationRead(db.pool,f.ctx,'get',{id:r.id}) as any).sourceStale,true);
  await assert.rejects(collectionObservationCommand(db.pool,f.ctx,'create',f.input,'stale'),{code:'REVISION_CONFLICT'});
  const revised={...data,fundsStage:'deposit_reported',status:'action_needed'},updated=await collectionObservationCommand(db.pool,f.ctx,'update',{data:revised},'update',r.id,1);
  assert.equal(updated.result.sourceStale,true);assert.deepEqual(updated.result.record.source,r.source);
  const history:any=await collectionObservationRead(db.pool,f.ctx,'versions',{id:r.id,limit:1});assert.equal(history.versions[0].snapshot.data.fundsStage,'check_reported_received');assert.equal(history.nextVersion,1);
  assert.equal((await collectionObservationRead(db.pool,f.ctx,'versions',{id:r.id,afterVersion:1}) as any).versions[0].snapshot.data.fundsStage,'deposit_reported');
  const results=await Promise.allSettled(['one','two'].map(key=>collectionObservationCommand(workers,f.ctx,'update',{data:{...revised,notes:key}},key,r.id,2)));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&(x as PromiseRejectedResult).reason.code==='REVISION_CONFLICT').length,1);
  await withScope(db.pool,f.ctx,async c=>{
   for(const table of ['billing_record','cash_record','cash_shadow_journal','shadow_journal','ar_shadow_journal'])assert.equal((await c.query(`SELECT count(*)::int n FROM roof_ops.${table}`)).rows[0].n,0,`${table} must have no financial effect`);
   assert.equal((await c.query('SELECT revision FROM roof_ops.insurance_claim WHERE id=$1',[f.claim.id])).rows[0].revision,2,'observation must not modify the claim');
  });
  await assert.rejects(collectionObservationRead(db.pool,{...f.ctx,branchIds:[branchA2Id]},'get',{id:r.id}),{code:'NOT_FOUND'});
  await assert.rejects(collectionObservationRead(db.pool,{...f.ctx,tenantId:tenantBWriter.tenantId,entityId:tenantBWriter.entityId,branchIds:tenantBWriter.branchIds},'get',{id:r.id}),{code:'FORBIDDEN'});
  await assert.rejects(collectionObservationRead(db.pool,{...f.ctx,grants:f.ctx.grants.filter(g=>g!=='claim-collections:read')},'get',{id:r.id}),{code:'FORBIDDEN'});
  await assert.rejects(collectionObservationCommand(db.pool,{...f.ctx,grants:f.ctx.grants.filter(g=>g!=='claim-collections:write')},'update',{data:revised},'denied-write',r.id,3),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:read') WHERE id=$1",[f.ctx.subject]);
  await assert.rejects(collectionObservationRead(db.pool,f.ctx,'get',{id:r.id}),{code:'FORBIDDEN'});
  await assert.rejects(collectionObservationCommand(db.pool,f.ctx,'update',{data:revised},'denied-read',r.id,3),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:read') WHERE id=$1",[f.ctx.subject]);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:write') WHERE id=$1",[f.ctx.subject]);
  await assert.rejects(collectionObservationCommand(db.pool,f.ctx,'update',{data:revised},'revoked-write',r.id,3),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:write') WHERE id=$1",[f.ctx.subject]);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claims:write') WHERE id=$1",[f.ctx.subject]);
  await assert.rejects(collectionObservationCommand(db.pool,f.ctx,'update',{data:revised},'revoked-claim-write',r.id,3),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claims:write') WHERE id=$1",[f.ctx.subject]);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claims:read') WHERE id=$1",[f.ctx.subject]);
  await assert.rejects(collectionObservationRead(db.pool,f.ctx,'get',{id:r.id}),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claims:read') WHERE id=$1",[f.ctx.subject]);
  await assert.rejects(editRecord(db.pool,f.ctx,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{branchId:branchA2Id}}),{code:'JOB_IDENTITY_RETAINED'});
  await editRecord(db.pool,f.ctx,{kind:'jobs',id:f.job.id,expectedRevision:1,payload:{state:'archived'}});
  await assert.rejects(collectionObservationCommand(db.pool,f.ctx,'create',{...f.input,claimRevision:2},'archived'),{code:'JOB_ARCHIVED'});
 }finally{await workers.end();await db.close();}
});

test('RLS isolates the observation and runtime cannot modify retained evidence',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;try{
  const f=await fixture(db);await collectionObservationCommand(db.pool,f.ctx,'create',f.input,'create');
  const count=(await withScope(db.pool,tenantBWriter,c=>c.query('SELECT count(*)::int n FROM roof_ops.claim_collection_observation'))).rows[0].n;assert.equal(count,0);
  const tables=['claim_collection_observation','claim_collection_observation_version','claim_collection_observation_command'];
  const role=(await db.pool.query("SELECT r.rolsuper,r.rolbypassrls,(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='roof_ops' AND c.relname=ANY($1::text[]) AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>r.oid) AS protected,has_table_privilege(current_user,'roof_ops.claim_collection_observation_version','UPDATE,DELETE') AS version_mutation,has_table_privilege(current_user,'roof_ops.claim_collection_observation_command','UPDATE,DELETE') AS command_mutation FROM pg_roles r WHERE r.rolname=current_user",[tables])).rows[0];
  assert.equal(role.rolsuper,false);assert.equal(role.rolbypassrls,false);assert.equal(role.protected,3);assert.equal(role.version_mutation,false);assert.equal(role.command_mutation,false);
  app=createApp({pool:db.pool,authenticate:async()=>f.ctx});assert.equal((await app.inject('/ready')).statusCode,200);
 }finally{await app?.close();await db.close();}
});

test('readiness requires each collection table to grant both select and insert',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
 const tables=['claim_collection_observation','claim_collection_observation_version','claim_collection_observation_command'];
 try{
  app=createApp({pool:db.pool,authenticate:async()=>tenantAWriter});
  assert.equal((await app.inject('/ready')).statusCode,200);
  for(const table of tables){
   for(const privilege of ['SELECT','INSERT']){
    await db.owner.query(`REVOKE ${privilege} ON roof_ops.${table} FROM roof_ops_runtime`);
    try{assert.equal((await app.inject('/ready')).statusCode,503,`${table} without ${privilege} must be not ready`);}
    finally{await db.owner.query(`GRANT ${privilege} ON roof_ops.${table} TO roof_ops_runtime`);}
    assert.equal((await app.inject('/ready')).statusCode,200,`${table} restored ${privilege}`);
   }
  }
 }finally{await app?.close();await db.close();}
});

test('concurrent same-key saves create one observation and revoked writers cannot replay',async()=>{
 const db=await setupDatabase(),workers=new Pool({connectionString:databaseEnvironment().databaseUrl,max:2});
 try{
  const f=await fixture(db);
  const results=await Promise.all([1,2].map(()=>collectionObservationCommand(workers,f.ctx,'create',f.input,'same-request')));
  assert.equal(results.filter(x=>x.replayed).length,1);
  assert.equal(results.filter(x=>!x.replayed).length,1);
  assert.equal(results[0]!.result.record.id,results[1]!.result.record.id);
  await withScope(db.pool,f.ctx,async c=>{
   for(const table of ['claim_collection_observation','claim_collection_observation_version','claim_collection_observation_command'])
    assert.equal((await c.query(`SELECT count(*)::int n FROM roof_ops.${table}`)).rows[0].n,1,`${table} must contain one result`);
  });
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:write') WHERE id=$1",[f.ctx.subject]);
  await assert.rejects(collectionObservationCommand(db.pool,f.ctx,'create',f.input,'same-request'),{code:'FORBIDDEN'});
 }finally{await workers.end();await db.close();}
});

test('retained observations survive denied customer and property reassignment without disclosing them',async()=>{
 const db=await setupDatabase();
 try{
  const f=await fixture(db),first=await collectionObservationCommand(db.pool,f.ctx,'create',f.input,'identity-create');
  const otherProperty=(await createRecord(db.pool,f.ctx,{kind:'properties',key:'identity-property',payload:{customerId:f.job.customerId,addressLine1:'2 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const otherCustomer=(await createRecord(db.pool,f.ctx,{kind:'customers',key:'identity-customer',payload:{displayName:'Other synthetic customer'}})).result.record;
  const otherCustomerProperty=(await createRecord(db.pool,f.ctx,{kind:'properties',key:'identity-customer-property',payload:{customerId:otherCustomer.id,addressLine1:'3 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const withoutPrivateGrants={...f.ctx,grants:f.ctx.grants.filter((g:string)=>!g.startsWith('claims:')&&!g.startsWith('claim-collections:'))};
  for(const payload of [{propertyId:otherProperty.id},{customerId:otherCustomer.id,propertyId:otherCustomerProperty.id},{branchId:branchA2Id}]){
   await assert.rejects(editRecord(db.pool,withoutPrivateGrants,{kind:'jobs',id:f.job.id,expectedRevision:1,payload}),{code:'JOB_IDENTITY_RETAINED'});
  }
  const current:any=await collectionObservationRead(db.pool,f.ctx,'get',{id:first.result.record.id});
  assert.deepEqual(current.data,first.result.record.data);assert.deepEqual(current.source,first.result.record.source);assert.equal(current.revision,1);
  await withScope(db.pool,f.ctx,async c=>{
   const job=(await c.query('SELECT customer_id,property_id,branch_id,revision FROM roof_ops.job WHERE id=$1',[f.job.id])).rows[0];
   assert.deepEqual(job,{customer_id:f.job.customerId,property_id:f.job.propertyId,branch_id:f.job.branchId,revision:1});
   for(const table of ['claim_collection_observation','claim_collection_observation_version','claim_collection_observation_command'])assert.equal((await c.query(`SELECT count(*)::int n FROM roof_ops.${table}`)).rows[0].n,1);
   for(const table of ['billing_record','cash_record','cash_shadow_journal','shadow_journal','ar_shadow_journal'])assert.equal((await c.query(`SELECT count(*)::int n FROM roof_ops.${table}`)).rows[0].n,0);
  });
 }finally{await db.close();}
});

async function waitForBlocked(owner:Pool,pid:number){
 const end=Date.now()+15000;
 while(Date.now()<end){if((await owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting)return;await new Promise(resolve=>setTimeout(resolve,20));}
 throw Error('Expected transaction lock wait');
}

test('revocation and branch deactivation win before a waiting collection write',async()=>{
 const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1}),blocker=await db.owner.connect();let locked=false;
 try{
  const f=await fixture(db),pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  await blocker.query('BEGIN');locked=true;await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);
  await blocker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:write') WHERE id=$1",[f.ctx.subject]);
  const first=collectionObservationCommand(worker,f.ctx,'create',f.input,'race-revoked').then(()=>null,(error:any)=>error);
  await waitForBlocked(db.owner,pid);await blocker.query('COMMIT');locked=false;assert.equal((await first)?.code,'FORBIDDEN');
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claim-collections:write') WHERE id=$1",[f.ctx.subject]);
  await blocker.query('BEGIN');locked=true;await blocker.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[f.ctx.tenantId,f.ctx.entityId]);
  await blocker.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]);
  const second=collectionObservationCommand(worker,f.ctx,'create',f.input,'race-branch').then(()=>null,(error:any)=>error);
  await waitForBlocked(db.owner,pid);await blocker.query('COMMIT');locked=false;assert.equal((await second)?.code,'NOT_FOUND');
  assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.claim_collection_observation'))).rows[0].n,0);
 }finally{
  if(locked)await blocker.query('ROLLBACK');blocker.release();
  await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await worker.end();await db.close();
 }
});
