import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimCommand} from '../src/claims/service.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {createApprovedRelease} from './helpers/claim-approved-release.js';
import {createNativeCollectionApplication} from './helpers/collection-native-application.js';
import {collectionPromiseFixture,externalOnJob} from './helpers/collection-promise.js';
import {payerObservation,reviewInvoice,savedCollectionEvent,sourceEvidence} from './helpers/collection-dispute.js';
import {setupDatabase} from './helpers/database.js';
import {fileHead} from './helpers/depreciation-file.js';
type V=Record<string,any>;

function match(head:V,terms:V,source:V,amountCents:string){return {action:'match_promise_receipt',...fileHead(head),termsSha256:terms.sha256,source,amountCents,sourceReference:'Matched against the observed application'};}
function undo(head:V,m:V){return {action:'void_promise_match',...fileHead(head),matchId:m.id,matchSha256:m.sha256,reason:'Correcting the application attribution',sourceReference:'Source review'};}
test('a partial matching payment keeps the current promise terms and exact invoice evidence, bounds a later amendment, and can be corrected after fulfillment',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const p=savedCollectionEvent(await f.postP('',f.offer)),path='/'+p.id,source=await externalOnJob(f);
    const wrong=await externalOnJob(f,{payerName:'Other actual carrier',appliedCents:'100'}),early=await externalOnJob(f,{applicationDate:'2020-02-10',receiptDate:'2020-02-10',appliedCents:'100'}),
      foreign=await externalOnJob(f,{sourceSystem:'QUICKBOOKS',accountReference:'Other operating books',appliedCents:'100'});
    const cand=path+'/receipt-candidates?kind=external';
    assert.deepEqual((await f.getP(cand)).json().items.map((i:V)=>i.source),[source]);assert.equal((await f.getP(cand,'reader')).statusCode,403);
    for(const s of [wrong,early,foreign])assert.equal((await f.postP(path,match(p,p,s,'1'))).statusCode,409);
    const cmd=match(p,p,source,'2500'),key=randomUUID(),m=savedCollectionEvent(await f.postP(path,cmd,key));
    let detail=(await f.getP(path)).json();assert.deepEqual([detail.fulfillment.matchedCents,detail.fulfillment.remainingCents,detail.revisionCapacity.minimumCents,detail.canVoid],['2500','2500','2500',false]);
    assert.equal(detail.fulfillment.items[0].terms.sha256,p.sha256);assert.equal(detail.fulfillment.items[0].application.sourceStatus,'externally_recorded');
    assert.equal((await f.getP(cand)).json().items[0].availableCents,'0');assert.equal((await f.postP(path,match(m,p,source,'1'))).statusCode,409);
    const revision={action:'revise',...fileHead(m),promisedBy:'Carrier contact',promiseDate:'2020-03-01',expectedDate:'2020-03-09',sourceKind:'written',sourceReference:'Revised obligation',
      evidence:sourceEvidence,reason:'Agreed lower final principal'};
    assert.equal((await f.postP(path,{...revision,promisedCents:'2499'})).statusCode,409);
    const close=savedCollectionEvent(await f.postP(path,{...revision,promisedCents:'2500'}));
    detail=(await f.getP(path)).json();assert.equal(detail.promise.status,'fulfilled');assert.equal(detail.fulfillment.remainingCents,'0');assert.equal(detail.revisionCapacity,null);
    const corrected=savedCollectionEvent(await f.postP(path,undo(close,m)));detail=(await f.getP(path)).json();
    assert.deepEqual([detail.promise.status,detail.fulfillment.matchedCents,detail.fulfillment.remainingCents,detail.fulfillment.items[0].status],['active','0','2500','voided']);
    assert.deepEqual((await f.postP(path,cmd,key)).json().event,m);
    const redone=savedCollectionEvent(await f.postP(path,match(corrected,close,source,'2500')));assert.equal(redone.data.terms.sha256,close.sha256);
    assert.equal((await f.getP(path)).json().promise.financialEffect,'none');
  }finally{await f.close();}
});
test('one reviewed application presented through claim and job routes cannot fund both a carrier decision and an invoice promise twice',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const claim=(await claimCommand(f.db.pool,f.writer,'create',{jobId:f.job.id,jobRevision:f.job.revision,data:{...f.claimData,claimReference:'Shared receipt case'}},randomUUID())).result.record;
    const a=await createApprovedRelease(f.app,claim.id,'admin','adminReviewer'),p=savedCollectionEvent(await f.postP('',f.offer)),path='/'+p.id;
    const source=await externalOnJob(f,{receiptDate:a.day,applicationDate:a.day});
    const dep=(amountCents:string)=>a.post(a.F,{action:'match_decision_receipt',...fileHead(a.decision),decisionId:a.decision.id,decisionSha256:a.decision.sha256,source,amountCents,sourceReference:'Shared source'});
    const pay=(amount:string)=>f.postP(path,match(p,p,source,amount));
    const contenders=await Promise.all([dep('5000'),pay('5000')]);assert.deepEqual(contenders.map(r=>r.statusCode).sort(),[201,409]);
    const depWon=contenders[0]!.statusCode===201;
    const winner=savedCollectionEvent(contenders[depWon?0:1]!);const other=savedCollectionEvent(await (depWon?pay('2000'):dep('2000')));
    const keyset=await withScope(f.db.pool,f.writer,c=>c.query("SELECT depreciation_event_id,promise_event_id,amount_cents FROM roof_ops.collection_application_reservation WHERE action='allocate' ORDER BY amount_cents DESC"),true);
    assert.deepEqual(keyset.rows.map(r=>[r.depreciation_event_id,r.promise_event_id,r.amount_cents]),depWon?[[winner.id,null,'5000'],[null,other.id,'2000']]:[[null,winner.id,'5000'],[other.id,null,'2000']]);
    const base='/v1/jobs/'+f.job.id+'/collection-applications/candidates?kind=external',available=async()=>(await f.app.inject({url:base,headers:{authorization:'writer'}})).json().items[0].availableCents;
    assert.equal(await available(),'0');
    if(depWon)savedCollectionEvent(await a.post(a.F,{action:'void_decision_match',...fileHead(winner),matchId:winner.id,matchSha256:winner.sha256,reason:'Correct attribution',sourceReference:'Controller'}));
    else savedCollectionEvent(await f.postP(path,undo(winner,winner)));
    assert.equal(await available(),'5000');
    const handoff=(await a.get('/v1/claims/'+claim.id+'/handoff')).json().report;assert.equal(handoff.depreciationFile.file.receiptMatches.items.length,1);
    assert.equal((await f.getP(path)).json().fulfillment.items.length,1);
  }finally{await f.close();}
});
test('a real native receipt application fulfills an eligible promise based on the exact original native invoice and payer before any bank confirmation',async()=>{
  const db=await setupDatabase(),old=process.env.ROOF_AR_SHADOW_POSTING;process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
  try{
    const n=await createNativeCollectionApplication(db),app=createApp({pool:db.pool,authenticate:async key=>key==='reviewer'?n.reviewer:n.writer});
    try{
      const job='/v1/jobs/'+n.job.id,D=job+'/collection-disputes/invoices',P=job+'/collection-promises';
      const get=(path:string)=>app.inject({url:path,headers:{authorization:'writer'}});
      const post=(path:string,payload:object,actor='writer')=>app.inject({method:'POST',url:path,payload,headers:{authorization:actor,'idempotency-key':randomUUID()}});
      const source=(await get(D+'/native')).json().items[0],s=savedCollectionEvent(await post(D,{...payerObservation,source:source.source,balanceAsOf:n.cash.day,
        portions:[{payerRole:'carrier',payerName:'Synthetic carrier',assignedCents:'17500',outstandingCents:'17500'}]}));
      const v=savedCollectionEvent(await post(D+'/'+s.id,reviewInvoice(s),'reviewer'));
      const p=savedCollectionEvent(await post(P,{action:'record',invoiceSourceId:s.id,invoiceSha256:v.sha256,payerIndex:0,disputeId:null,promisedBy:'Carrier representative',
        promisedCents:'9000',promiseDate:n.cash.day,expectedDate:n.cash.day,sourceKind:'conversation',sourceReference:'Phone conversation',evidence:null}));
      const candidates=(await get(P+'/'+p.id+'/receipt-candidates?kind=roofus')).json();assert.deepEqual(candidates.items[0].source,n.source);
      const m=savedCollectionEvent(await post(P+'/'+p.id,match(p,p,n.source,'9000')));assert.equal(m.data.application.receiptCents,'17500');assert.equal(m.data.application.bankClearanceVerified,false);
      const result=(await get(P+'/'+p.id)).json();assert.equal(result.promise.status,'fulfilled');assert.equal(result.fulfillment.remainingCents,'0');assert.equal(result.canMatchReceipt,false);
      assert.equal(result.fulfillment.items[0].application.sourceStatus,'accepted_preparation');
    }finally{await app.close();}
  }finally{await db.close();if(old===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;else process.env.ROOF_AR_SHADOW_POSTING=old;}
});
