import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {createApp} from '../src/http/app.js';
import {tenantAWriter} from './helpers/principals.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {contractFixture,acceptance,newJob} from './helpers/contract-fixture.js';
import {contractCommand,contractRead,contractManifest} from '../src/contracts/service.js';
import {deliveryCommand,dispatchDelivery,deliveryCallback} from '../src/deliveries/service.js';
import {proposalCommand} from '../src/proposals/service.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {ApiError} from '../src/domain/errors.js';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {branchA2Id,tenantBWriter,tenantAOtherEntity} from './helpers/principals.js';
test('contract routes expose disabled-by-default synthetic job conversion',async()=>{
 const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:async()=>({...tenantAWriter,grants:[...operatingGrants]})});try{const r=await app.inject({method:'GET',url:'/v1/contracts'});assert.equal(r.statusCode,200,r.body);assert.equal(r.json().syntheticConversionsEnabled,false);assert.deepEqual(r.json().records,[]);}finally{await app.close();await db.close();}
});
test('contract evidence, independent acceptance and idempotent conversion create one canonical draft with frozen planned budget',async()=>{
 const db=await setupDatabase();let app;try{
  const f=await contractFixture(db);let principal=f.ctx;app=createApp({pool:db.pool,authenticate:async()=>principal,contracts:f.contractOptions});
  const send=(url:string,payload:any,rev?:number,key:string=randomUUID())=>app!.inject({method:'POST',url,headers:{'idempotency-key':key,...(rev?{'if-match':String(rev)}:{})},payload});
  const first=await send('/v1/contracts',f.contractInput,undefined,'record');assert.equal(first.statusCode,201,first.body);const r=first.json().record,id=r.id;
  assert.equal(r.mode,'synthetic');assert.equal(r.legalAccepted,false);assert.equal(r.handoff.contractPrice.totalCents,'148844');assert.equal(r.handoff.plannedBudget.costCents,'110000');assert.equal(r.handoff.financialEffect,'none');
  assert.deepEqual((await send('/v1/contracts',f.contractInput,undefined,'record')).json(),first.json());assert.equal((await send('/v1/contracts',f.contractInput)).statusCode,409);
  assert.equal((await send('/v1/contracts/'+id+'/convert',newJob(),1)).statusCode,409);
  assert.equal((await send('/v1/contracts/'+id+'/accept',acceptance(r),1)).statusCode,403);principal=f.reviewer;
  assert.equal((await send('/v1/contracts/'+id+'/accept',{...acceptance(r),handoffSha256:'0'.repeat(64)},1)).statusCode,409);
  const accepted=await send('/v1/contracts/'+id+'/accept',acceptance(r),1,'accept');assert.equal(accepted.statusCode,200,accepted.body);
  principal=f.ctx;const before=await withScope(db.pool,f.ctx,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.job)::int AS jobs,(SELECT count(*) FROM roof_ops.audit_event)::int AS audits')).rows[0]);
  const converted=await send('/v1/contracts/'+id+'/convert',newJob(),2,'convert');assert.equal(converted.statusCode,200,converted.body);const result=converted.json();assert.equal(result.record.state,'converted');assert.equal(result.job.state,'draft');assert.equal(result.job.customerId,f.customer.id);assert.equal(result.job.propertyId,f.property.id);assert.deepEqual((await send('/v1/contracts/'+id+'/convert',newJob(),2,'convert')).json(),result);
  assert.equal((await send('/v1/contracts/'+id+'/convert',newJob('DIFFERENT'),2)).statusCode,409);assert.equal((await send('/v1/contracts/'+id+'/void',{reason:'Cannot rewrite converted contract'},3)).statusCode,409);
  const after=await withScope(db.pool,f.ctx,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.job)::int AS jobs,(SELECT count(*) FROM roof_ops.audit_event)::int AS audits')).rows[0]);assert.equal(after.jobs,before.jobs+1);assert.equal(after.audits,before.audits+1);
  const handoff=(await app.inject({method:'GET',url:'/v1/jobs/'+result.job.id+'/contract-handoff'})).json();assert.equal(handoff.record.id,id);assert.equal(handoff.conversion.snapshot.handoffSha256,r.handoffSha256);assert.equal(handoff.conversion.snapshot.job.id,result.job.id);
  assert.equal((await contractManifest(db.pool,f.ctx)).versions.length,3);await assert.rejects(withScope(db.pool,f.ctx,c=>c.query('DELETE FROM roof_ops.contract_conversion')),/permission denied/);
  principal={...f.ctx,grants:f.ctx.grants.filter(g=>g!=='jobs:create')};assert.equal((await send('/v1/contracts/'+id+'/convert',newJob(),2,'convert')).statusCode,403);
  principal={...f.ctx,branchIds:[branchA2Id]};assert.equal((await send('/v1/contracts/'+id+'/convert',newJob(),2,'convert')).statusCode,404);
 }finally{await app?.close();await db.close();}
});
test('contract command feature flag cannot bypass the synthetic database marker or signature verifier',async()=>{
 const db=await setupDatabase();try{
  const f=await contractFixture(db);await assert.rejects(contractCommand(db.pool,f.ctx,'record',f.contractInput,'bad-signature',undefined,undefined,{...f.contractOptions,verifier:{...f.options.adapter,verifyEvent:()=>false}}),e=>(e as ApiError).code==='CONTRACT_INTEGRITY');
  assert.equal(databaseEnvironment().testName,'roof_phase2a_test');await db.owner.query("COMMENT ON DATABASE roof_phase2a_test IS 'unrecognized_contract_test_marker'");
  try{await assert.rejects(f.record(),e=>(e as ApiError).code==='CONVERSION_DISABLED');}finally{await db.owner.query("COMMENT ON DATABASE roof_phase2a_test IS 'roof_phase2a_synthetic'");}
  assert.equal((await f.record()).result.record.state,'recorded');
 }finally{await db.close();}
});
test('source revocation or commercial changes after acceptance prevent job creation but retain voidable historical evidence',async()=>{
 for(const kind of ['revoke','proposal','customer']){const db=await setupDatabase();try{
  const f=await contractFixture(db),r=(await f.record()).result.record;await contractCommand(db.pool,f.reviewer,'accept',acceptance(r),'accept',r.id,1,f.contractOptions);
  if(kind==='revoke')await deliveryCommand(db.pool,f.ctx,'withdraw',{reason:'Revoke accepted source'},'revoke',f.execution.id,5,f.options);
  else if(kind==='proposal')await proposalCommand(db.pool,f.ctx,'revise',{reason:'New terms required'},'revise',f.proposal.id,4);
  else await editRecord(db.pool,f.ctx,{kind:'customers',id:f.customer.id,expectedRevision:1,payload:{displayName:'Changed canonical customer'}});
  await assert.rejects(contractCommand(db.pool,f.ctx,'convert',newJob(),'stale-convert',r.id,2,f.contractOptions),e=>(e as ApiError).code==='SOURCE_CONFLICT');
  assert.equal((await withScope(db.pool,f.ctx,c=>c.query('SELECT count(*)::int AS n FROM roof_ops.job'))).rows[0].n,0);
  await contractCommand(db.pool,f.ctx,'void',{reason:'Retain original source; superseded before conversion'},'void',r.id,2,f.contractOptions);assert.equal((await contractManifest(db.pool,f.ctx)).versions.length,3);
 }finally{await db.close();}}
});
test('prepared, expired, declined and withdrawn deliveries cannot become accepted-contract evidence',async()=>{
 const db=await setupDatabase();try{
  const f=await contractFixture(db);
  const candidate=async(id:string,revision:number)=>assert.rejects(contractCommand(db.pool,f.ctx,'record',{...f.contractInput,deliveryId:id,sourceRevision:revision},randomUUID(),undefined,undefined,f.contractOptions),e=>(e as ApiError).code==='EXECUTION_NOT_ELIGIBLE');
  const prepared=(await f.create('prepared-source')).result.record;await candidate(prepared.id,1);
  await deliveryCommand(db.pool,f.ctx,'expire',{reason:'Expired before execution'},'expire',prepared.id,1,{...f.options,now:()=>Date.parse(f.input.expiresAt)});await candidate(prepared.id,2);
  const withdrawn=(await f.create('withdrawn-source')).result.record;await deliveryCommand(db.pool,f.ctx,'withdraw',{reason:'No execution'},'withdraw',withdrawn.id,1,f.options);await candidate(withdrawn.id,2);
  const declined=(await f.create('declined-source')).result.record;await deliveryCommand(db.pool,f.reviewer,'authorize',{artifactSha256:declined.artifactSha256,verifiedRecipient:true,acknowledgeSynthetic:true,reason:'Verify test recipient'},'decline-auth',declined.id,1,f.options);const sent=(await dispatchDelivery(db.pool,f.ctx,declined.id,2,'decline-dispatch',f.options)).result.record;
  const event={eventId:'decline-contract-source',tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchId:declined.branchId,deliveryId:declined.id,reference:sent.providerReference,artifactSha256:declined.artifactSha256,recipientEmail:declined.recipient.email,kind:'declined' as const,occurredAt:new Date(f.options.now()).toISOString(),signerName:'',consent:false};await deliveryCallback(db.pool,event,f.options.adapter.attestLocal(event),f.options);await candidate(declined.id,4);
 }finally{await db.close();}
});
test('explicit existing job linking respects its reviewed revision and preserves fields while locking contractual lineage',async()=>{
 const db=await setupDatabase();try{
  const f=await contractFixture(db),r=(await f.record()).result.record;await contractCommand(db.pool,f.reviewer,'accept',acceptance(r),'accept',r.id,1,f.contractOptions);
  const j=(await createRecord(db.pool,f.ctx,{kind:'jobs',key:'existing',payload:{number:'EXISTING-TEST',name:'Explicit existing draft',branchId:r.branchId,customerId:r.customerId,propertyId:r.propertyId,state:'draft'}})).result.record;
  const input={method:'link',jobNumber:null,jobName:null,jobId:j.id,jobRevision:1,reason:'Explicitly reviewed compatible draft',acknowledgeSynthetic:true};
  const renamed=await editRecord(db.pool,f.ctx,{kind:'jobs',id:j.id,expectedRevision:1,payload:{name:'Reviewed newer name'}});
  await assert.rejects(contractCommand(db.pool,f.ctx,'convert',input,'stale-job',r.id,2,f.contractOptions),e=>(e as ApiError).code==='JOB_REVISION_CONFLICT');
  const linked=(await contractCommand(db.pool,f.ctx,'convert',{...input,jobRevision:2},'link',r.id,2,f.contractOptions)).result;assert.deepEqual(linked.job,renamed.record);assert.equal(linked.auditEventId,null);
  const otherProperty=(await createRecord(db.pool,f.ctx,{kind:'properties',key:'other-property',payload:{customerId:r.customerId,addressLine1:'Other property',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  await assert.rejects(editRecord(db.pool,f.ctx,{kind:'jobs',id:j.id,expectedRevision:2,payload:{propertyId:otherProperty.id}}),e=>(e as ApiError).status===409&&(e as ApiError).code==='JOB_IDENTITY_RETAINED');
  const edited=await editRecord(db.pool,f.ctx,{kind:'jobs',id:j.id,expectedRevision:2,payload:{name:'Later operational job name'}});assert.equal(edited.record.revision,3);assert.equal((await contractManifest(db.pool,f.ctx)).conversions[0].snapshot.job.name,'Reviewed newer name');
  assert.equal((await contractRead(db.pool,f.ctx,'job',{id:j.id})).record.id,r.id);
 }finally{await db.close();}
});
test('conversion races, number conflicts and failed history writes cannot leave orphan jobs or duplicate handoffs',async()=>{
 const db=await setupDatabase(),pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});try{
  const f=await contractFixture(db);const same=await Promise.all([contractCommand(pool,f.ctx,'record',f.contractInput,'race-record',undefined,undefined,f.contractOptions),contractCommand(pool,f.ctx,'record',f.contractInput,'race-record',undefined,undefined,f.contractOptions)]);assert.equal(same.filter(x=>x.replayed).length,1);const r=same[0].result.record;
  await contractCommand(pool,f.reviewer,'accept',acceptance(r),'accept',r.id,1,f.contractOptions);
  await createRecord(pool,f.ctx,{kind:'jobs',key:'collision',payload:{number:'COLLISION',name:'Retained existing job',branchId:r.branchId,customerId:r.customerId,propertyId:r.propertyId,state:'draft'}});
  await assert.rejects(contractCommand(pool,f.ctx,'convert',newJob('COLLISION'),'collision',r.id,2,f.contractOptions),e=>(e as ApiError).code==='DUPLICATE_RECORD');assert.equal((await contractRead(pool,f.ctx,'get',{id:r.id})).revision,2);
  const before=await withScope(pool,f.ctx,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.job)::int AS jobs,(SELECT count(*) FROM roof_ops.audit_event)::int AS audits')).rows[0]);
  await db.owner.query("CREATE FUNCTION roof_ops.fail_contract_version() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.action='convert' THEN RAISE EXCEPTION 'synthetic conversion history failure'; END IF; RETURN NEW; END$$");await db.owner.query('CREATE TRIGGER fail_contract_version BEFORE INSERT ON roof_ops.contract_version FOR EACH ROW EXECUTE FUNCTION roof_ops.fail_contract_version()');
  try{await assert.rejects(contractCommand(pool,f.ctx,'convert',newJob('ROLLBACK'),'rollback',r.id,2,f.contractOptions),e=>(e as ApiError).status===503);}finally{await db.owner.query('DROP TRIGGER fail_contract_version ON roof_ops.contract_version');await db.owner.query('DROP FUNCTION roof_ops.fail_contract_version()');}
  const rollback=await withScope(pool,f.ctx,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.job)::int AS jobs,(SELECT count(*) FROM roof_ops.audit_event)::int AS audits,(SELECT count(*) FROM roof_ops.contract_conversion)::int AS conversions')).rows[0]);assert.equal(rollback.jobs,before.jobs);assert.equal(rollback.audits,before.audits);assert.equal(rollback.conversions,0);
  const conversions=await Promise.allSettled([contractCommand(pool,f.ctx,'convert',newJob('ONE'),'convert-a',r.id,2,f.contractOptions),contractCommand(pool,f.ctx,'convert',newJob('TWO'),'convert-b',r.id,2,f.contractOptions)]);assert.equal(conversions.filter(x=>x.status==='fulfilled').length,1);assert.equal((conversions.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');assert.equal((await contractManifest(pool,f.ctx)).conversions.length,1);
 }finally{await pool.end();await db.close();}
});
test('source eligibility, feature configuration, current scope/replay and historical integrity fail closed',async()=>{
 const db=await setupDatabase();try{
  const f=await contractFixture(db);
  await assert.rejects(contractCommand(db.pool,f.ctx,'record',f.contractInput,'disabled'),e=>(e as ApiError).code==='CONVERSION_DISABLED');
  await assert.rejects(contractCommand(db.pool,f.ctx,'record',{...f.contractInput,sourceRevision:4},'old',undefined,undefined,f.contractOptions),e=>(e as ApiError).code==='SOURCE_CONFLICT');
  const r=(await f.record()).result.record;
  for(const denied of [{...f.ctx,branchIds:[branchA2Id]},{...tenantBWriter,grants:f.ctx.grants},{...tenantAOtherEntity,grants:f.ctx.grants}]){assert.equal((await contractRead(db.pool,denied,'list')).records.length,0);await assert.rejects(contractRead(db.pool,denied,'versions',{id:r.id}),e=>(e as ApiError).status===404);}
  await assert.rejects(contractCommand(db.pool,{...f.ctx,branchIds:[branchA2Id]},'record',f.contractInput,'contract-record',undefined,undefined,f.contractOptions),e=>(e as ApiError).status===404);
  await deliveryCommand(db.pool,f.ctx,'withdraw',{reason:'Revoke before company acceptance'},'revoke',f.execution.id,5,f.options);await assert.rejects(contractCommand(db.pool,f.reviewer,'accept',acceptance(r),'revoked',r.id,1,f.contractOptions),e=>(e as ApiError).code==='SOURCE_CONFLICT');
  await contractCommand(db.pool,f.ctx,'void',{reason:'Retain voided evidence'},'void',r.id,1,f.contractOptions);assert.equal((await contractRead(db.pool,f.ctx,'get',{id:r.id})).state,'voided');assert.equal((await contractManifest(db.pool,f.ctx)).versions.length,2);
  const manifest=await contractManifest(db.pool,f.ctx),receipt=manifest.receipts[0];await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.contract_receipt SET response=jsonb_set(response,'{versionId}','\"missing\"') WHERE subject=$1 AND key=$2",[receipt.subject,receipt.key]));await assert.rejects(contractManifest(db.pool,f.ctx),e=>(e as ApiError).code==='CONTRACT_INTEGRITY');
 }finally{await db.close();}
});
