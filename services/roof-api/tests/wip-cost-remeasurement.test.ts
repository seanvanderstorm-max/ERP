import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {costToCostEarnings} from '../src/wip/illustrative-wip.js';
import {measurementFixture} from './helpers/wip-measurement.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('a $100,000 signed contract with $32,000 eligible costs moves from $40,000 to $32,000 earned after repricing the forecast and independently approving an $8,000 negative adjustment',async()=>{
  const f=await measurementFixture();try{
    const a=await f.make('4800000'),s=await f.measurement(),d=s.candidate;assert.equal(d.position.priceCents,'10000000');assert.equal(d.eligibleActualCents,'3200000');assert.equal(d.eligibleForecastCents,'8000000');
    assert.equal(d.earnedCents,'4000000');assert.equal(d.prior,null);assert.equal(d.priorEarnedCents,'0');assert.equal(d.adjustmentCents,'4000000');
    const {sha256,...bytes}=d;assert.equal(proposalHash(bytes),sha256);const cmd=f.prepareMeasurement(s),key=randomUUID(),p=wipSaved(await f.post(f.M,cmd,key));
    assert.equal((await f.post(f.M,f.measureDecision(await f.measurement(),p))).statusCode,409);const first=await f.accept(p);assert.equal((await f.measurement()).canPrepare,false);
    const b=await f.make('6800000'),next=await f.measurement();assert.equal(next.candidate.prior.sha256,first.sha256);assert.equal(next.candidate.earnedCents,'3200000');assert.equal(next.candidate.adjustmentCents,'-800000');
    const second=wipSaved(await f.post(f.M,f.prepareMeasurement(next)));const accepted=await f.accept(second);assert.equal(accepted.data.position.forecast.sha256,b.sha256);
    assert.equal(accepted.data.adjustmentCents,'-800000');assert.equal(accepted.financialEffect,'none');assert.equal(accepted.target.sha256,second.sha256);
    assert.deepEqual((await f.get(f.M+'/revisions/'+first.revision)).json().event,first);assert.equal(first.data.position.forecast.sha256,a.sha256);
    assert.deepEqual((await f.post(f.M,cmd,key)).json().event,p);assert.equal((await f.app.inject({url:accepted.data.prior.apiPath,headers:{authorization:'writer'}})).json().event.sha256,first.sha256);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.deepEqual(manifest.wipMeasurementReviewEvents?.map((r:V)=>r.event.sha256),[p.sha256,first.sha256,second.sha256,accepted.sha256]);
  }finally{await f.close();}
});
test('the whole-cent earnings calculation rounds the full ratio once, detects a stale forecast on review and permits a returned proposal to be recalculated',async()=>{
  const f=await measurementFixture();try{
    assert.equal(costToCostEarnings(1n,1n,2n),1n);assert.equal(costToCostEarnings(10000000n,1n,3n),3333333n);
    await f.make('6400000');const first=await f.measurement();assert.equal(first.candidate.rawProgressBasisPoints,'3333');assert.equal(first.candidate.rawEarnedCents,'3333333');
    const p=wipSaved(await f.post(f.M,f.prepareMeasurement(first)));await f.make('4800000');const stale=await f.measurement('reviewer');assert.equal(stale.canReview,true);assert.equal(stale.canAccept,false);
    assert.equal((await f.post(f.M,f.measureDecision(stale,p),randomUUID(),'reviewer')).statusCode,409);wipSaved(await f.post(f.M,f.measureDecision(stale,p,'return'),randomUUID(),'reviewer'));
    const current=await f.measurement();assert.equal(current.accepted,null);assert.equal(current.candidate.prior,null);const fresh=wipSaved(await f.post(f.M,f.prepareMeasurement(current)));
    const decision=f.measureDecision(await f.measurement(),fresh),race=await Promise.all([f.post(f.M,decision,randomUUID(),'reviewer'),f.post(f.M,decision,randomUUID(),'reviewer')]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    await f.make('-1200000');const over=await f.measurement();assert.equal(over.candidate.status,'ceiling_review_required');assert.equal(over.candidate.rawProgressBasisPoints,'16000');assert.equal(over.candidate.rawEarnedCents,'16000000');assert.equal(over.candidate.earnedCents,null);assert.equal(over.canPrepare,false);
    assert.equal((await f.post(f.M,f.prepareMeasurement(over))).statusCode,409);
  }finally{await f.close();}
});
