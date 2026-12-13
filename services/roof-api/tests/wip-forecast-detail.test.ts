import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {forecastFixture,observedCommitment} from './helpers/wip-forecast-detail.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';

test('a job forecast combines reviewed adjusted actuals, exact outstanding real commitments and signed remaining estimates by category with separate eligible totals',async()=>{
  const f=await forecastFixture();try{
    const pending=wipSaved(await f.post(f.C,observedCommitment()));assert.equal((await f.reviewCommitment(pending,'writer')).statusCode,409);
    assert.equal((await f.get(f.F+'/commitments')).json().items.length,0);const po=wipSaved(await f.reviewCommitment(pending));
    assert.equal((await f.post(f.C,observedCommitment())).statusCode,409);
    await f.observe(observedCommitment({sourceSystem:'Supplier statement'}));
    const rows=(await f.get(f.F+'/commitments')).json().items;assert.equal(rows.length,1);assert.equal(rows[0].reports.length,2);assert.equal(rows[0].source.remainingCents,'300000');
    const prior=await f.forecastState();const ka=wipSaved(await f.post(f.Q,f.move(await f.state(),'MAT-25','reverse','1250','excluded',null)));
    assert.equal((await f.post(f.F,f.prepare(prior))).statusCode,409);const state=await f.forecastState();assert.equal(state.basis.adjustment.sha256,ka.sha256);assert.equal(state.canSave,true);
    const values={labor:{remainingEstimateCents:'4500000',eligibleRemainingEstimateCents:'4500000'},materials:{eligibleCommitmentCents:'250000'},
      other:{remainingEstimateCents:'-10000',eligibleRemainingEstimateCents:'-5000',basis:'Expected documented return credit on unused freight.'}};
    const key=randomUUID(),cmd=f.prepare(state,values);
    assert.equal((await f.post(f.F,{...cmd,categories:cmd.categories.slice(1)})).statusCode,400);
    assert.equal((await f.post(f.F,{...cmd,categories:cmd.categories.map((r:V)=>r.category==='materials'?{...r,eligibleCommitmentCents:'300001'}:r)})).statusCode,409);
    const a=wipSaved(await f.post(f.F,cmd,key));assert.equal(a.totals.actualCents,'3316050');assert.equal(a.totals.eligibleActualCents,'3200000');
    assert.equal(a.totals.commitmentCents,'300000');assert.equal(a.totals.remainingEstimateCents,'4490000');assert.equal(a.totals.toCompleteCents,'4790000');
    assert.equal(a.totals.forecastCents,'8106050');assert.equal(a.totals.eligibleForecastCents,'7945000');assert.equal(a.adjustment.sha256,ka.sha256);
    const mat=a.categories.find((r:V)=>r.category==='materials');assert.equal(mat.actualCents,'108750');assert.equal(mat.eligibleForecastCents,'250000');
    assert.deepEqual((await f.get(f.F+'/revisions/1')).json().event,a);assert.deepEqual((await f.post(f.F,cmd,key)).json().event,a);
    const target=await f.app.inject({url:rows[0].source.apiPath,headers:{authorization:'writer'}});assert.equal(target.json().event.status,'verified');
    assert.deepEqual((await f.get(f.C+'/'+po.sourceId+'/revisions/2')).json().event,po);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.deepEqual(manifest.wipForecastDetailEvents?.[0]?.event,a);assert.equal(manifest.wipCommitmentSourceEvents?.length,4);
  }finally{await f.close();}
});
test('actual outstanding amounts follow their dated independently checked statements, same-day contradictory mirrors block a new forecast, and prior forecast evidence stays reproducible',async()=>{
  const f=await forecastFixture();try{
    const one=wipSaved(await f.post(f.C,observedCommitment())),a=wipSaved(await f.reviewCommitment(one)),first=wipSaved(await f.post(f.F,f.prepare(await f.forecastState())));
    const latest=await f.observe(observedCommitment({...fileHead(a),asOfDate:'2025-11-02',remainingCents:'35000',reason:'November delivery brought down the unfilled order.'}),a);
    assert.equal((await f.forecastState()).sourceCurrent,true);const october=(await f.get(f.F+'/commitments')).json().items[0];assert.equal(october.source.sha256,a.sha256);
    const november=(await f.get('/wip-workpaper/forecasts/2025-11-03/commitments')).json().items[0];assert.equal(november.source.sha256,latest.sha256);assert.equal(november.source.remainingCents,'35000');
    const mirror=await f.observe(observedCommitment({sourceSystem:'Verified vendor copy',remainingCents:'299999'}));const blocked=await f.forecastState();assert.equal(blocked.basis.conflicts,true);assert.equal(blocked.canSave,false);
    assert.equal((await f.post(f.F,f.prepare(blocked))).statusCode,409);assert.equal((await f.get(f.F+'/commitments')).json().items[0].source,null);
    const fixed=await f.observe(observedCommitment({sourceSystem:'Verified vendor copy',...fileHead(mirror),remainingCents:'300000',reason:'Supplier corrected their October statement.'}),mirror);
    const state=await f.forecastState();assert.equal(state.canSave,true);const revised=wipSaved(await f.post(f.F,f.prepare(state,{equipment:{remainingEstimateCents:'4500',eligibleRemainingEstimateCents:'0'}})));
    assert.equal(revised.totals.forecastCents,String(BigInt(first.totals.forecastCents)+4500n));assert.ok(revised.commitments[0].reports.some((r:V)=>r.sha256===fixed.sha256));
    assert.deepEqual((await f.get(f.F+'/revisions/1')).json().event,first);assert.equal((await f.post(f.C+'/'+latest.sourceId,observedCommitment({...fileHead(latest),reference:'OTHER',reason:'Rename original.'}))).statusCode,409);
  }finally{await f.close();}
});

test('a restricted preparer cannot commit a forecast missing private purchase evidence, while protected historical source and forecast bytes remain readable to authorized operators',async()=>{
  const f=await forecastFixture();try{
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'contract-balance.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nOutstanding commitment\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const e=await f.observe(observedCommitment({kind:'subcontract',vendorName:'Private framing vendor',evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}}));
    const s=(await f.get(f.F,'restricted')).json(),rows=(await f.get(f.F+'/commitments','restricted')).json();assert.deepEqual(rows.items,[]);assert.equal(s.canSave,false);
    assert.ok(!JSON.stringify(s).includes('Private framing vendor'));assert.equal((await f.post(f.F,f.prepare(s),randomUUID(),'restricted')).statusCode,409);
    const a=wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),{labor:{remainingEstimateCents:'-5000000',eligibleRemainingEstimateCents:'-5000000',basis:'Documented anticipated contractor credit beyond the balance of the job.'}})));
    assert.ok(BigInt(a.totals.eligibleForecastCents)<0n);const old=(await f.get(f.F+'/revisions/1','restricted')).json();assert.equal(old.restricted,true);assert.equal(old.event,null);assert.equal(old.summary.totals.forecastCents,a.totals.forecastCents);
    assert.deepEqual((await f.get(f.F+'/revisions/1')).json().event,a);assert.equal((await f.get(f.C+'/'+e.sourceId+'/revisions/2','restricted')).statusCode,403);
  }finally{await f.close();}
});
