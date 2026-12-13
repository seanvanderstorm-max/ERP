import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {deficiencyFixture} from './helpers/depreciation-deficiency.js';
import {fileHead} from './helpers/depreciation-file.js';

async function decisionFixture(){
  const f=await deficiencyFixture();
  const decision={action:'record_carrier_decision',...fileHead(f.filed),filingId:f.filed.id,filingSha256:f.filed.sha256,decisionDate:f.filing.filedDate,
    carrierReference:'Carrier determination A',approvedCents:'10500',approvedReason:'Completed roof verified.\nPhoto accepted.',deniedCents:'2200',deniedReason:'Accessory excluded from determination',
    evidence:{kind:'external_reference',reference:'Carrier benefit notice A',sha256:null}};
  return {...f,decision};
}
test('partial determinations reconcile requested, separately approved and denied amounts to the remaining unresolved portion and keep revisions separate',async()=>{
  const f=await decisionFixture();
  try{
    const baseline=(await f.get(f.F)).json();assert.equal(baseline.file.carrierDecisions,undefined);assert.equal(baseline.carrierDecisions.current.outstandingCents,'25000');
    const key=randomUUID(),one=await f.post(f.F,f.decision,key);assert.equal(one.statusCode,201,one.body);const a=one.json().event;
    let view=(await f.get(f.F)).json();assert.deepEqual([view.carrierDecisions.current.approvedCents,view.carrierDecisions.current.deniedCents,view.carrierDecisions.current.outstandingCents],['10500','2200','12300']);
    assert.equal(view.carrierDecisions.items[0].approvedReason,f.decision.approvedReason);assert.equal(view.canVoidFiling,false);
    const rest={...f.decision,...fileHead(a),carrierReference:'Carrier determination B',approvedCents:'0',approvedReason:null,deniedCents:'12300'};
    assert.equal((await f.post(f.F,{...rest,deniedCents:'12301'})).statusCode,409);
    const two=await f.post(f.F,rest);assert.equal(two.statusCode,201,two.body);const b=two.json().event;
    view=(await f.get(f.F)).json();assert.equal(view.carrierDecisions.current.outstandingCents,'0');
    const second=(await f.post(f.F,{...f.packet,...fileHead(b),priorPacketSha256:f.edition.sha256,reason:'Different request after carrier review',
      requests:[{...f.packet.requests[0]!,amountCents:'17000'}]})).json().event;
    const review=(await f.review(second,second)).json().event;
    const filed=await f.post(f.F,{...f.filing,...fileHead(review),packetVersion:2,packetSha256:second.sha256,reviewSha256:review.sha256,carrierReference:'New actual filing'});assert.equal(filed.statusCode,201,filed.body);
    const newFiling=filed.json().event;view=(await f.get(f.F)).json();
    assert.deepEqual(view.carrierDecisions.byFiling.map((r:Record<string,any>)=>[r.requestedCents,r.approvedCents,r.deniedCents,r.outstandingCents]),[['25000','10500','14500','0'],['17000','0','0','17000']]);
    assert.equal(view.file.carrierDecisions.current.filingId,newFiling.id);assert.deepEqual(view.carrierDecisions,view.file.carrierDecisions);
    const undo={action:'void_carrier_decision',...fileHead(newFiling),decisionId:b.id,decisionSha256:b.sha256,reason:'Carrier corrected the denial letter instrument',sourceReference:'Notice B correction'};
    const v=await f.post(f.F,undo);assert.equal(v.statusCode,201,v.body);view=(await f.get(f.F)).json();assert.equal(view.carrierDecisions.byFiling[0].outstandingCents,'12300');
    assert.equal(view.carrierDecisions.items[1].voided.event.sha256,v.json().event.sha256);assert.equal(view.carrierDecisions.current.requestedCents,'17000');
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.carrierDecisions,view.carrierDecisions);
    assert.deepEqual((await f.post(f.F,f.decision,key)).json().event,a);assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents?.filter(r=>r.event.action.includes('carrier_decision')).map(r=>r.event.id),[a.id,b.id,v.json().event.id]);
  }finally{await f.close();}
});
test('carrier decision capture enforces exact source, cent arithmetic, nonzero portion reasons, branch and concurrent capacity',async()=>{
  const f=await decisionFixture();
  try{
    for(const invalid of [{decisionDate:'2000-01-01'},{decisionDate:'9999-01-01'},{approvedCents:'1.50'},{approvedReason:null},{deniedReason:null},
      {approvedCents:'0'},{approvedCents:'0',approvedReason:null,deniedCents:'0',deniedReason:null}])assert.equal((await f.post(f.F,{...f.decision,...invalid})).statusCode,400);
    assert.equal((await f.post(f.F,{...f.decision,filingSha256:f.edition.sha256})).statusCode,409);assert.equal((await f.post(f.F,f.decision,randomUUID(),'reader')).statusCode,403);
    const privateProof=await f.file(f.job.id,'carrier-decision.pdf'),cmd={...f.decision,approvedCents:'19000',deniedCents:'0',deniedReason:null,evidence:privateProof};
    const ran=await Promise.all([f.post(f.F,cmd),f.post(f.F,{...cmd,carrierReference:'Concurrent distinct decision'})]);assert.deepEqual(ran.map(v=>v.statusCode).sort(),[201,409]);
    const a=ran.find(r=>r.statusCode===201)!.json().event;
    assert.equal((await f.post(f.F,{...cmd,...fileHead(a),carrierReference:a.data.carrierReference,approvedCents:'1'})).statusCode,409);
    assert.equal((await f.post(f.F,{...cmd,...fileHead(a),carrierReference:'Other allocation',approvedCents:'6001'})).statusCode,409);
    assert.equal((await f.get(f.F)).json().carrierDecisions.current.outstandingCents,'6000');
    const v=(await f.post(f.F,{action:'void_carrier_decision',...fileHead(a),decisionId:a.id,decisionSha256:a.sha256,reason:'Duplicate notice',sourceReference:'Verification'})).json().event;
    assert.equal((await f.get(f.F)).json().canVoidFiling,true);
    const closed=await f.post(f.F,{action:'void_filing_receipt',...fileHead(v),filingId:f.filed.id,filingSha256:f.filed.sha256,reason:'Source identified corrected receipt',sourceReference:'Receipt correction'});assert.equal(closed.statusCode,201,closed.body);
    const end=(await f.get(f.F)).json();assert.equal(end.file.carrierDecisions.current,null);assert.deepEqual(end.carrierDecisions.byFiling,[]);assert.equal(end.carrierDecisions.items[0].status,'voided');
  }finally{await f.close();}
});
