import {syntheticDeliveryAdapter} from './helpers/delivery-adapter.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {createApp} from '../src/http/app.js';
import {tenantAWriter} from './helpers/principals.js';
import {operatingGrants} from '../scripts/provision-identity.js';
import {deliveryFixture} from './helpers/delivery-fixture.js';
import {deliveryCommand,deliveryRead,dispatchDelivery,recipientRead,recipientAction,deliveryCallback,deliveryManifest} from '../src/deliveries/service.js';
import {proposalCommand} from '../src/proposals/service.js';
import {ApiError} from '../src/domain/errors.js';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import type {ProviderEvent} from '../src/deliveries/adapter.js';
import {branchA2Id,tenantBWriter,tenantAOtherEntity} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
test('controlled delivery routes exist and production has no configured send adapter',async()=>{
 const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:async()=>({...tenantAWriter,grants:[...operatingGrants]})});
 try{const r=await app.inject({method:'GET',url:'/v1/deliveries'});assert.equal(r.statusCode,200,r.body);assert.equal(r.json().adapterConfigured,false);assert.deepEqual(r.json().records,[]);}finally{await app.close();await db.close();}
});
const token=()=>randomBytes(32).toString('base64url'),sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const auth=(r:any)=>({artifactSha256:r.artifactSha256,verifiedRecipient:true,acknowledgeSynthetic:true,reason:'Exact artifact and synthetic recipient verified'});
test('delivery artifact, independent authorization, stable dispatch, private capability and synthetic signature preserve exact frozen terms',async()=>{
 const db=await setupDatabase();try{
  const f=await deliveryFixture(db),o=f.options,ctx=f.ctx;const created=await f.create(),r=created.result.record,id=r.id;
  assert.equal(r.state,'prepared');assert.ok(r.artifactHtml.includes('&lt;script&gt;'));assert.ok(!r.artifactHtml.includes('<script>'));assert.equal(sha(r.artifactHtml),r.artifactSha256);assert.ok(r.artifactHtml.includes('1488.44'));
  for(const s of ['unitCost','markupPercent','priceProvenance','grossProfitCents','Ground observations'])assert.equal(r.artifactHtml.includes(s),false);
  assert.deepEqual((await f.create()).result,created.result);
  await assert.rejects(deliveryCommand(db.pool,ctx,'authorize',auth(r),'self-denied',id,1,o),e=>(e as ApiError).code==='SEPARATE_REVIEWER_REQUIRED');
  await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'authorize',id,1,o);
  const sent=await dispatchDelivery(db.pool,ctx,id,2,'dispatch',o);assert.equal(sent.result.record.state,'sent');assert.deepEqual((await dispatchDelivery(db.pool,ctx,id,2,'dispatch',o)).result,sent.result);
  const secret=token(),link=await deliveryCommand(db.pool,ctx,'link',{tokenHash:sha(secret)},'link',id,3,o);assert.ok(link.result.linkId);assert.equal(JSON.stringify(link).includes(secret),false);
  const view=await recipientRead(db.pool,secret,o);assert.equal(view.mode,'synthetic');assert.equal(view.artifactSha256,r.artifactSha256);for(const s of ['unitCost','sourceSnapshot','signatureEvidence','tenantId'])assert.equal(JSON.stringify(view).includes(s),false);
  const seen={action:'view',artifactSha256:r.artifactSha256,name:'',email:'',consent:false};assert.equal((await recipientAction(db.pool,secret,seen,'view',o)).state,'viewed');assert.equal((await recipientAction(db.pool,secret,seen,'view',o)).replayed,true);
  const sign={action:'sign',artifactSha256:r.artifactSha256,name:f.input.recipient.name,email:f.input.recipient.email,consent:true};
  await assert.rejects(recipientAction(db.pool,secret,{...sign,artifactSha256:'0'.repeat(64)},'tampered',o),e=>(e as ApiError).code==='ARTIFACT_CONFLICT');await assert.rejects(recipientAction(db.pool,secret,{...sign,email:'other@example.invalid'},'wrong-person',o),e=>(e as ApiError).status===400);
  assert.equal((await recipientAction(db.pool,secret,sign,'sign',o)).state,'executed');assert.equal((await recipientAction(db.pool,secret,sign,'sign',o)).replayed,true);
  const executed=await deliveryRead(db.pool,ctx,'get',{id},o);assert.equal(executed.signatureEvidence.legalExecution,false);assert.equal(executed.signatureEvidence.artifactSha256,r.artifactSha256);assert.equal(o.adapter.verifyEvent(executed.signatureEvidence.event,executed.signatureEvidence.providerSignature),true);
  await deliveryCommand(db.pool,ctx,'withdraw',{reason:'Revoke access after execution; retain evidence'},'revoke',id,6,o);await assert.rejects(recipientRead(db.pool,secret,o),e=>(e as ApiError).status===410);assert.equal((await deliveryRead(db.pool,ctx,'get',{id},o)).state,'executed');
  assert.equal((await deliveryManifest(db.pool,ctx)).versions.length,7);
  await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.delivery_version')),/permission denied/);
 }finally{await db.close();}
});
test('uncertain effects retry with stable provider identity; withdrawal and expiry prevent recipient actions',async()=>{
 const db=await setupDatabase();try{
  const f=await deliveryFixture(db),r=(await f.create()).result.record,id=r.id;await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'authorize',id,1,f.options);
  let calls=0;const effects=new Set<string>(),base=f.options.adapter,o={...f.options,adapter:{...base,send:async(p:any)=>{calls++;effects.add(p.effectKey);const receipt=await base.send(p);if(calls===1)throw Error('Synthetic lost provider response after effect');return receipt;}}};
  await assert.rejects(dispatchDelivery(db.pool,f.ctx,id,2,'dispatch',o),e=>(e as ApiError).code==='DELIVERY_UNCERTAIN');assert.equal((await deliveryRead(db.pool,f.ctx,'get',{id},o)).state,'authorized');assert.equal((await dispatchDelivery(db.pool,f.ctx,id,2,'dispatch',o)).result.record.state,'sent');assert.equal(calls,1);assert.equal(effects.size,1);
  const a=token();await deliveryCommand(db.pool,f.ctx,'link',{tokenHash:sha(a)},'link-a',id,3,o);const b=token();await deliveryCommand(db.pool,f.ctx,'link',{tokenHash:sha(b)},'link-b',id,4,o);await assert.rejects(recipientRead(db.pool,a,o),e=>(e as ApiError).status===410);
  const expired={...o,now:()=>Date.parse(f.input.expiresAt)};await assert.rejects(recipientRead(db.pool,b,expired),e=>(e as ApiError).status===410);await assert.rejects(recipientAction(db.pool,b,{action:'sign',artifactSha256:r.artifactSha256,name:f.input.recipient.name,email:f.input.recipient.email,consent:true},'late-sign',expired),e=>(e as ApiError).status===410);
  const before=await deliveryRead(db.pool,f.ctx,'list',{}, {...o,now:()=>Date.parse(f.input.expiresAt)-1});
  assert.equal(before.records.find((entry:any)=>entry.id===id).effectiveState,'sent');
  const current=await deliveryRead(db.pool,f.ctx,'list',{},expired),listed=current.records.find((entry:any)=>entry.id===id);
  assert.equal(listed.state,'sent');
  assert.equal(listed.effectiveState,'expired');
  assert.equal((await deliveryRead(db.pool,f.ctx,'get',{id},expired)).effectiveState,listed.effectiveState);
  const ended=await deliveryCommand(db.pool,f.ctx,'expire',{reason:'Delivery expiry observed'},'expiry',id,5,expired);assert.equal(ended.result.record.state,'expired');assert.equal((await deliveryManifest(db.pool,f.ctx)).versions.length,6);
 }finally{await db.close();}
});
test('authenticated provider events bind exact envelope and recipient, deduplicate, and reject forged or terminal changes',async()=>{
 const db=await setupDatabase();try{
  const f=await deliveryFixture(db),r=(await f.create()).result.record,id=r.id,o=f.options;await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'authorize',id,1,o);const sent=(await dispatchDelivery(db.pool,f.ctx,id,2,'dispatch',o)).result.record;
  const event:ProviderEvent={eventId:'provider-view',tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchId:r.branchId,deliveryId:id,reference:sent.providerReference,artifactSha256:r.artifactSha256,recipientEmail:r.recipient.email,kind:'viewed',occurredAt:new Date(o.now()).toISOString(),signerName:'',consent:false};
  await assert.rejects(deliveryCallback(db.pool,event,'forged',o),e=>(e as ApiError).status===401);
  for(const bad of [{...event,reference:'syn-wrong'},{...event,recipientEmail:'wrong@example.invalid'},{...event,artifactSha256:'0'.repeat(64)}])await assert.rejects(deliveryCallback(db.pool,bad,o.adapter.attestLocal(bad),o),e=>(e as ApiError).code==='EVENT_MISMATCH');
  const sig=o.adapter.attestLocal(event);assert.equal((await deliveryCallback(db.pool,event,sig,o)).replayed,false);assert.equal((await deliveryCallback(db.pool,event,sig,o)).replayed,true);
  assert.equal((await deliveryCallback(db.pool,event,sig,{...o,now:()=>o.now()+3600000})).replayed,true);
  await assert.rejects(deliveryCallback(db.pool,{...event,kind:'declined'},o.adapter.attestLocal({...event,kind:'declined'}),o),e=>(e as ApiError).code==='IDEMPOTENCY_CONFLICT');
  await deliveryCommand(db.pool,f.ctx,'withdraw',{reason:'Recipient access withdrawn'},'withdraw',id,4,o);const late={...event,eventId:'late-execution',kind:'executed' as const,signerName:r.recipient.name,consent:true};await assert.rejects(deliveryCallback(db.pool,late,o.adapter.attestLocal(late),o),e=>(e as ApiError).status===410);
  const old={...event,eventId:'stale-event',occurredAt:'2026-10-17T17:00:00.000Z'};await assert.rejects(deliveryCallback(db.pool,old,o.adapter.attestLocal(old),o),e=>(e as ApiError).code==='STALE_EVENT');assert.equal((await deliveryRead(db.pool,f.ctx,'get',{id},o)).state,'withdrawn');
 }finally{await db.close();}
});
test('a committed provider effect survives adapter restart and reconciles after failed finalization and withdrawal',async()=>{
 const db=await setupDatabase();try{
  const f=await deliveryFixture(db),r=(await f.create()).result.record,id=r.id,o=f.options;await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'authorize',id,1,o);
  await db.owner.query("CREATE FUNCTION roof_ops.test_finalize_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.action='dispatch' THEN RAISE EXCEPTION 'synthetic finalize failure'; END IF; RETURN NEW; END$$");await db.owner.query('CREATE TRIGGER test_finalize BEFORE INSERT ON roof_ops.delivery_version FOR EACH ROW EXECUTE FUNCTION roof_ops.test_finalize_failure()');
  try{await assert.rejects(dispatchDelivery(db.pool,f.ctx,id,2,'uncertain-dispatch',o),e=>(e as ApiError).status===503);}finally{await db.owner.query('DROP TRIGGER test_finalize ON roof_ops.delivery_version');await db.owner.query('DROP FUNCTION roof_ops.test_finalize_failure()');}
  const manifest=await deliveryManifest(db.pool,f.ctx);assert.equal(manifest.providerEffects.length,1);assert.equal(manifest.outbox[0].state,'pending');
  await deliveryCommand(db.pool,f.ctx,'withdraw',{reason:'Withdraw after crash-equivalent finalization failure'},'withdraw',id,2,o);
  let sends=0;const reconciled=await dispatchDelivery(db.pool,f.ctx,id,2,'uncertain-dispatch',{...o,adapter:{...syntheticDeliveryAdapter(db.pool,f.adapterKey),send:async()=>{sends++;throw Error('Must reconcile without sending');}}});
  assert.equal(reconciled.result.record.state,'withdrawn');assert.equal(reconciled.result.record.providerReference,manifest.providerEffects[0].response.reference);assert.equal(sends,0);assert.equal((await deliveryManifest(db.pool,f.ctx)).providerEffects.length,1);
 }finally{await db.close();}
});
test('a declined recipient command confirms its lost response while new signing and revoked replay stay denied',async()=>{
 const db=await setupDatabase();try{
  const f=await deliveryFixture(db),r=(await f.create()).result.record,id=r.id,o=f.options;await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'authorize',id,1,o);await dispatchDelivery(db.pool,f.ctx,id,2,'dispatch',o);
  const secret=token();await deliveryCommand(db.pool,f.ctx,'link',{tokenHash:sha(secret)},'link',id,3,o);const input={action:'decline',artifactSha256:r.artifactSha256,name:'',email:'',consent:false};
  assert.equal((await recipientAction(db.pool,secret,input,'decline',o)).state,'declined');assert.equal((await recipientAction(db.pool,secret,input,'decline',o)).replayed,true);
  await assert.rejects(recipientAction(db.pool,secret,{...input,action:'sign',name:r.recipient.name,email:r.recipient.email,consent:true},'new-sign',o),e=>(e as ApiError).status===409);
  await deliveryCommand(db.pool,f.ctx,'withdraw',{reason:'Revoke declined link'},'withdraw',id,5,o);await assert.rejects(recipientAction(db.pool,secret,input,'decline',o),e=>(e as ApiError).status===410);
 }finally{await db.close();}
});
test('reconciliation never creates a previously unobserved effect after withdrawal',async()=>{
 const db=await setupDatabase();try{
  const f=await deliveryFixture(db),r=(await f.create()).result.record,id=r.id,o=f.options;await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'authorize',id,1,o);
  let sends=0;const failed={...o,adapter:{...o.adapter,send:async()=>{sends++;throw Error('Failed before any provider effect');}}};await assert.rejects(dispatchDelivery(db.pool,f.ctx,id,2,'dispatch',failed),e=>(e as ApiError).status===503);
  await deliveryCommand(db.pool,f.ctx,'withdraw',{reason:'Cancel before provider effect'},'withdraw',id,2,o);await assert.rejects(dispatchDelivery(db.pool,f.ctx,id,2,'dispatch',failed),e=>(e as ApiError).status===410);assert.equal(sends,1);assert.equal((await deliveryManifest(db.pool,f.ctx)).providerEffects.length,0);
 }finally{await db.close();}
});
test('uncertain committed effects reconcile after expiry or proposal supersession without sending again',async()=>{
 for(const kind of ['expiry','supersession']){const db=await setupDatabase();try{
  const f=await deliveryFixture(db),r=(await f.create()).result.record,id=r.id,o=f.options;await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'authorize',id,1,o);
  const lost={...o,adapter:{...o.adapter,send:async(p:any)=>{await o.adapter.send(p);throw Error('Lost after provider commit');}}};await assert.rejects(dispatchDelivery(db.pool,f.ctx,id,2,'uncertain',lost),e=>(e as ApiError).status===503);
  if(kind==='supersession')await proposalCommand(db.pool,f.ctx,'revise',{reason:'Supersede prepared source'},'source-revise',f.proposal.id,4);
  const reconciled=await dispatchDelivery(db.pool,f.ctx,id,2,'uncertain',{...o,...(kind==='expiry'?{now:()=>Date.parse(r.expiresAt)}:{}),adapter:{...o.adapter,send:async()=>{throw Error('Reconciliation must not send');}}});
  assert.equal(reconciled.result.record.state,kind==='expiry'?'expired':'withdrawn');assert.ok(reconciled.result.record.providerReceipt);assert.equal((await deliveryManifest(db.pool,f.ctx)).providerEffects.length,1);
 }finally{await db.close();}}
});
test('delivery source changes, scoped replay, concurrent dispatch and failed version writes preserve invariants',async()=>{
 const db=await setupDatabase(),pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});try{
  const f=await deliveryFixture(db),r=(await f.create()).result.record,id=r.id,o=f.options;
  await db.owner.query("CREATE FUNCTION roof_ops.test_delivery_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic history failure'; END$$");await db.owner.query('CREATE TRIGGER test_delivery_version BEFORE INSERT ON roof_ops.delivery_version FOR EACH ROW EXECUTE FUNCTION roof_ops.test_delivery_failure()');
  try{await assert.rejects(deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'atomic-auth',id,1,o),e=>(e as ApiError).status===503);}finally{await db.owner.query('DROP TRIGGER test_delivery_version ON roof_ops.delivery_version');await db.owner.query('DROP FUNCTION roof_ops.test_delivery_failure()');}
  assert.equal((await deliveryManifest(db.pool,f.ctx)).outbox.length,0);await deliveryCommand(db.pool,f.reviewer,'authorize',auth(r),'atomic-auth',id,1,o);
  let release!:()=>void,entered!:()=>void;const gate=new Promise<void>(r=>release=r),started=new Promise<void>(r=>entered=r),blocked={...o,adapter:{...o.adapter,send:async(p:any)=>{entered();await gate;return o.adapter.send(p);}}};
  const sending=dispatchDelivery(pool,f.ctx,id,2,'race-dispatch',blocked);await started;await assert.rejects(dispatchDelivery(pool,f.ctx,id,2,'other-dispatch',blocked),e=>(e as ApiError).code==='DELIVERY_BUSY');await deliveryCommand(pool,f.ctx,'withdraw',{reason:'Withdraw during uncertain send'},'race-withdraw',id,2,o);release();const observed=await sending;assert.equal(observed.result.record.state,'withdrawn');assert.ok(observed.result.record.providerReceipt);assert.equal((await deliveryManifest(pool,f.ctx)).outbox[0].state,'done');
  for(const denied of [{...f.ctx,branchIds:[branchA2Id]},{...tenantBWriter,grants:f.ctx.grants},{...tenantAOtherEntity,grants:f.ctx.grants}]){assert.equal((await deliveryRead(pool,denied,'list',{},o)).records.length,0);await assert.rejects(deliveryRead(pool,denied,'versions',{id},o),e=>(e as ApiError).status===404);}
  await assert.rejects(deliveryCommand(pool,{...f.ctx,branchIds:[branchA2Id]},'create',f.input,'fixture-envelope',undefined,undefined,o),e=>(e as ApiError).status===404);
  await assert.rejects(deliveryCommand(pool,{...f.ctx,grants:f.ctx.grants.filter(g=>g!=='deliveries:create')},'create',f.input,'fixture-envelope',undefined,undefined,o),e=>(e as ApiError).status===403);
  const second=(await f.create('second-envelope')).result.record;await proposalCommand(pool,f.ctx,'revise',{reason:'New proposal terms'},'proposal-change',f.proposal.id,4);await assert.rejects(deliveryCommand(pool,f.reviewer,'authorize',auth(second),'stale-auth',second.id,1,o),e=>(e as ApiError).code==='SOURCE_CONFLICT');
  for(const recipient of [{name:'Real address',email:'customer@example.com'},{name:'Blank',email:'bad'}])await assert.rejects(deliveryCommand(pool,f.ctx,'create',{...f.input,recipient},randomUUID(),undefined,undefined,o),e=>(e as ApiError).status===400);
  const manifest=await deliveryManifest(pool,f.ctx),receipt=manifest.receipts[0];await withScope(db.owner,f.ctx,c=>c.query("UPDATE roof_ops.delivery_receipt SET response=jsonb_set(response,'{versionId}','\"missing\"') WHERE subject=$1 AND key=$2",[receipt.subject,receipt.key]));await assert.rejects(deliveryManifest(pool,f.ctx),e=>(e as ApiError).code==='DELIVERY_INTEGRITY');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM roof_ops.delivery')).rows[0].n,0);
 }finally{await pool.end();await db.close();}
});
