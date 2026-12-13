import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {forecastFixture,observedCommitment} from './helpers/wip-forecast-detail.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('zero and negative eligible forecast each produce their own blocking exception while gross stays positive and the original classified cost and forecast sources remain inspectable',async()=>{
  const f=await forecastFixture();try{
    const po=await f.observe(observedCommitment());const make=async(amount:string,eligible:string)=>wipSaved(await f.post(f.F,
      f.prepare(await f.forecastState(),{materials:{eligibleCommitmentCents:'0'},labor:{remainingEstimateCents:amount,eligibleRemainingEstimateCents:eligible,basis:'Controller estimate citing an expected original labor cost credit.'}})));
    const assess=async(e:V)=>(await f.get(f.F+'/revisions/'+e.revision+'/cost-basis')).json().assessment;
    const zero=await make('-3200000','-3200000'),a=await assess(zero);assert.equal(a.grossForecastCents,'417300');assert.equal(a.eligibleForecastCents,'0');assert.equal(a.progressBasisPoints,null);
    assert.equal(a.canMeasure,false);assert.deepEqual(a.exceptions.map((e:V)=>[e.code,e.severity,e.amountCents]),[['zero_eligible_forecast','blocking','0']]);
    const lab=a.categories.find((r:V)=>r.category==='labor');assert.equal(lab.actualSources[0].ruleCode,'LABOR');assert.equal(lab.actualSources[0].amountCents,'3200000');
    const mat=a.categories.find((r:V)=>r.category==='materials');assert.equal(mat.commitments[0].source.sha256,po.sha256);
    for(const pin of [a.forecast,a.policy,a.classification,lab.actualSources[0].source,mat.commitments[0].source])assert.equal((await f.app.inject({url:pin.apiPath,headers:{authorization:'writer'}})).json().event.sha256,pin.sha256);
    const negative=await make('-3200001','-3200001'),b=await assess(negative);assert.equal(b.eligibleForecastCents,'-1');assert.equal(b.exceptions[0].code,'negative_eligible_forecast');assert.equal(b.progressBasisPoints,null);
    const usable=await make('2800000','2800000'),c=await assess(usable);assert.equal(c.canMeasure,true);assert.equal(c.progressBasisPoints,'5333');
    const excessive=await make('-1000000','-1000000'),d=await assess(excessive);assert.equal(d.progressBasisPoints,'14545');
    const onlyGross=await make('-3617300','0'),g=await assess(onlyGross);assert.equal(g.grossForecastCents,'0');assert.equal(g.canMeasure,true);assert.equal(g.progressBasisPoints,'10000');
    assert.deepEqual(g.exceptions.map((e:V)=>[e.code,e.severity]),[['zero_gross_forecast','review']]);const {sha256,...bytes}=a;assert.equal(proposalHash(bytes),sha256);assert.deepEqual(await assess(zero),a);
  }finally{await f.close();}
});
test('negative earned-cost numerator identifies the reviewed corrections without calculating a percentage from those credits',async()=>{
  const f=await forecastFixture();try{
    const hold=wipSaved(await f.post(f.Q,f.move(await f.state(),'L-203','reclassify','3200000','eligible','awaiting_evidence')));
    const credit=wipSaved(await f.post(f.Q,f.move(await f.state(),'MAT-C','reclassify','-10000','excluded','eligible')));
    const source=wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),{labor:{remainingEstimateCents:'60000',eligibleRemainingEstimateCents:'60000'}})));
    const a=(await f.get(f.F+'/revisions/1/cost-basis')).json().assessment;assert.equal(a.forecast.sha256,source.sha256);assert.equal(a.eligibleForecastCents,'50000');
    assert.equal(a.exceptions[0].code,'negative_eligible_actual');assert.equal(a.canMeasure,false);assert.equal(a.progressBasisPoints,null);assert.equal(a.adjustment.sha256,credit.sha256);
    assert.equal(a.categories.find((r:V)=>r.category==='labor').adjustments[0].sha256,hold.sha256);
    const pin=a.categories.find((r:V)=>r.category==='materials').adjustments[0];assert.deepEqual((await f.app.inject({url:pin.apiPath,headers:{authorization:'writer'}})).json().event,credit);
  }finally{await f.close();}
});
