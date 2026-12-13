import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {customerAcceptanceFixture} from './helpers/wip-acceptance.js';
import {assignPolicy,assignmentPath} from './helpers/wip-assignment.js';
import {billingLine} from './helpers/wip-billing-reconciliation.js';
import {positionDecision,positionDraft,positionFixture} from './helpers/wip-position.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('independent controller confirms $32,000 earned versus $35,000 before-tax billings, keeps the $3,500 hold within gross and reproduces the exact approved source editions after a correction',async()=>{
  const f=await positionFixture();try{
    const s=await f.position(),candidate=s.candidate;assert.equal(s.canPrepare,true);assert.equal(candidate.earned.measurement.sha256,f.measure.sha256);assert.equal(candidate.billing.sha256,f.billing.sha256);
    assert.deepEqual(candidate.amounts,{earnedCents:'3200000',grossBilledCents:'3500000',retainedIncludedCents:'350000',positionCents:'-300000',overbilledCents:'300000',underbilledCents:'0'});
    const p=await f.preparePosition(),cmd=positionDecision(await f.position(),p),k=randomUUID();assert.equal((await f.post(f.P,cmd)).statusCode,409);
    const v=wipSaved(await f.post(f.P,cmd,k,'reviewer'));assert.deepEqual((await f.post(f.P,cmd,k,'reviewer')).json().event,v);assert.equal((await f.position()).canPrepare,false);
    assert.deepEqual((await f.get(f.P+'/revisions/2')).json().event,v);assert.deepEqual((await f.get(f.billingPath+'/revisions/1')).json().event,f.billing);
    await f.recordBill(billingLine({kind:'credit',documentKey:'CR-800',grossCents:'-400000',retainedCents:'-40000'}));assert.equal((await f.position()).candidate,null);
    wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));const changed=await f.position();
    assert.equal(changed.candidate.amounts.underbilledCents,'100000');assert.deepEqual(changed.accepted,v);
    const second=await f.preparePosition();await f.make('4800000');assert.equal((await f.position('reviewer')).canAccept,false);
    assert.equal((await f.post(f.P,positionDecision(await f.position(),second),randomUUID(),'reviewer')).statusCode,409);await f.decidePosition(second,'return');
    assert.equal((await f.position()).accepted.sha256,v.sha256);assert.equal((await financeManifest(f.db.pool,f.writer)).wipContractPositionEvents?.length,4);
  }finally{await f.close();}
});
test('point-in-time position counts only allocated independently accepted work at this economic cutoff, preserves earlier acceptance after later withdrawal and blocks an accepted but unpriced obligation',async()=>{
  const f=await customerAcceptanceFixture();try{
    const P='/wip-workpaper/positions/'+f.cutoff,B='/wip-workpaper/billings/'+f.cutoff,state=async()=>(await f.get(P)).json();
    const empty=(await f.get(B)).json();wipSaved(await f.post(B,{action:'save_billing_reconciliation',expectedRevision:0,expectedSha256:null,previewSha256:empty.preview.sha256,reason:null,
      sourceReference:'Reviewed the full job billing register with zero billings.',evidence:{kind:'external_reference',reference:'Complete job billing register',sha256:'b'.repeat(64)}}));
    assert.equal((await state()).candidate.amounts.earnedCents,'0');
    const accept=wipSaved(await f.post(f.A,f.observation(await f.state(),'MAIN','3200000')));const checked=await f.review(accept),s=await state();
    assert.equal(s.candidate.amounts.underbilledCents,'3200000');assert.deepEqual(s.candidate.earned.acceptances.map((r:V)=>r.sha256),[checked.sha256]);
    const p=wipSaved(await f.post(P,positionDraft(s))),v=wipSaved(await f.post(P,positionDecision(await state(),p),randomUUID(),'reviewer'));
    const next='2025-11-30',A='/wip-workpaper/acceptances/'+next,price='/wip-workpaper/price-bridges/'+next;
    wipSaved(await f.post(assignmentPath+'/'+next,assignPolicy(f.acceptanceMap,f.acceptancePolicy.policy,f.acceptancePolicy.review)));
    wipSaved(await f.post(price,f.bridgeCommand((await f.get(price)).json())));const later=(await f.get(A)).json();
    const withdraw=wipSaved(await f.post(A,{...f.observation(later,'MAIN'),mode:'withdraw',signer:null,acceptedDate:null,reason:'Owner withdrew in November under separate evidence.'}));
    wipSaved(await f.post(A,f.decision((await f.get(A)).json(),withdraw),randomUUID(),'reviewer'));assert.equal((await f.get(A)).json().items[0].active,null);
    assert.equal((await f.state()).items[0].active.sha256,checked.sha256);assert.equal((await state()).candidate.sha256,s.candidate.sha256);
    await f.review(wipSaved(await f.post(f.A,f.observation(await f.state(),'FLASH'))));assert.equal((await state()).state,'unpriced_acceptance');assert.equal((await state()).canPrepare,false);
    assert.deepEqual((await f.get(P+'/revisions/2')).json().event,v);
  }finally{await f.close();}
});
