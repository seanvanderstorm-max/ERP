import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {fileHead} from './helpers/depreciation-file.js';
import {forecastFixture,observedCommitment} from './helpers/wip-forecast-detail.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('nonadjacent forecast revisions reconcile both gross and eligible category effects, including offsets, evidence-only changes, overlap elimination, and original edition reasons',async()=>{
  const f=await forecastFixture();try{
    await f.observe(observedCommitment());const g=(await f.get(f.F+'/commitments')).json().items[0];
    const material={remainingEstimateCents:'500000',eligibleRemainingEstimateCents:'400000',eligibleCommitmentCents:'250000'},labor={remainingEstimateCents:'4500000',eligibleRemainingEstimateCents:'4300000'};
    const a=wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),{materials:material,labor})));
    const chosen=[{key:g.key,sourceSha256:g.source.sha256,amountCents:'150000',eligibleAmountCents:'120000',basis:'PO-782 already included in estimator quantities.'}];
    const b=wipSaved(await f.post(f.F,{...f.prepare(await f.forecastState(),{materials:material,labor:{...labor,remainingEstimateCents:'4700000',eligibleRemainingEstimateCents:'4500000'}}),
      reason:'Earlier labor plan included a second crew.',overlaps:chosen}));
    const third=wipSaved(await f.post(f.F,{...f.prepare(await f.forecastState(),{materials:material,labor,overhead:{basis:'Supervisor confirmed overhead is entirely covered by another contract.'}}),
      reason:'Reverted the crew plan after owner confirmed sequence.',overlaps:chosen}));
    const path=f.F+'/compare?fromRevision=1&toRevision=3',result=(await f.get(path)).json(),{sha256,...comparison}=result.comparison;
    assert.equal(proposalHash(comparison),sha256);assert.deepEqual(comparison.editions.map((r:V)=>r.sha256),[a.sha256,b.sha256,third.sha256]);assert.deepEqual(comparison.fromTotals,a.totals);
    assert.deepEqual(comparison.totals.effects,{actualCents:'0',commitmentCents:'0',estimateCents:'0',overlapCents:'-150000'});assert.equal(comparison.totals.eligibleForecastChangeCents,'-120000');
    const laborRow=comparison.categories.find((r:V)=>r.category==='labor');assert.equal(laborRow.changed,true);assert.deepEqual(laborRow.reasons.map((r:V)=>r.revision),[2,3]);assert.equal(laborRow.forecastChangeCents,'0');
    const mat=comparison.categories.find((r:V)=>r.category==='materials');assert.equal(mat.eligibleEffects.overlapCents,'-120000');assert.equal(mat.reasons[0].reason,b.reason);
    const overhead=comparison.categories.find((r:V)=>r.category==='overhead');assert.equal(overhead.changed,true);assert.equal(overhead.forecastChangeCents,'0');assert.equal(overhead.reasons[0].revision,3);
    assert.equal(comparison.categories.find((r:V)=>r.category==='other').changed,false);
    for(const pin of [comparison.from,comparison.to])assert.equal((await f.app.inject({url:pin.apiPath,headers:{authorization:'writer'}})).json().event.sha256,pin.sha256);
    const more=wipSaved(await f.post(f.F,{...f.prepare(await f.forecastState(),{materials:material,labor}),overlaps:[],reason:'Owner excluded the ordered materials from the estimate.'}));
    assert.equal(more.revision,4);assert.deepEqual((await f.get(path)).json(),result);assert.equal((await f.get(f.F+'/compare?fromRevision=4&toRevision=2')).statusCode,400);
    assert.equal((await f.get(f.F+'/compare?fromRevision=1&toRevision=5')).statusCode,404);
  }finally{await f.close();}
});
test('an intermediate edition with a private contract cannot leak vendor/source movement to a reader who can open both endpoints',async()=>{
  const f=await forecastFixture();try{
    const po=await f.observe(observedCommitment()),a=wipSaved(await f.post(f.F,f.prepare(await f.forecastState())));
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'supplier.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nSupplier commitment\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const hidden=await f.observe(observedCommitment({...fileHead(po),evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256},reason:'Internal supporting file.'}),po);
    wipSaved(await f.post(f.F,{...f.prepare(await f.forecastState()),reason:'Private vendor confirmation reviewed.'}));
    await f.observe(observedCommitment({...fileHead(hidden),reason:'Published vendor balance confirmation.'}),hidden);const b=wipSaved(await f.post(f.F,f.prepare(await f.forecastState())));
    assert.equal((await f.get(f.F+'/revisions/1','restricted')).json().event.sha256,a.sha256);assert.equal((await f.get(f.F+'/revisions/3','restricted')).json().event.sha256,b.sha256);
    const path=f.F+'/compare?fromRevision=1&toRevision=3',restricted=(await f.get(path,'restricted')).json();assert.deepEqual(restricted,{comparison:null,restricted:true,financialEffect:'none'});
    const full=(await f.get(path)).json().comparison;assert.equal(full.totals.forecastChangeCents,'0');assert.equal(full.categories.find((r:V)=>r.category==='materials').changed,true);
  }finally{await f.close();}
});
