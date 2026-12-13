import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {rollforwardCalculation} from '../src/wip/period-rollforwards.js';
import {billingLine} from './helpers/wip-billing-reconciliation.js';
import {saveRollforward,twoPeriodFixture} from './helpers/wip-rollforward.js';
import {wipSaved} from './helpers/wip-workpaper.js';
test('two actual accepted closing positions tie from $3,000 overbilled to $4,000 underbilled through separately attributable price, cost, measurement and gross billing changes',async()=>{
  const f=await twoPeriodFixture();try{
    const start=f.P+'/rollforward',first=(await f.get(start)).json().candidate;assert.equal(first.kind,'opening_anchor');assert.equal(first.opening.positionCents,'-300000');assert.equal(first.effects.netMovementCents,'0');
    const s=await f.getRoll(),v=s.candidate;assert.equal(v.kind,'period_movement');assert.equal(v.opening.position.sha256,f.earlier.sha256);assert.equal(v.closing.position.sha256,f.later.sha256);
    assert.equal(v.opening.earnedCents,'3200000');assert.equal(v.closing.earnedCents,'4400000');assert.equal(v.closing.grossBilledCents,'4000000');
    assert.deepEqual(v.effects,{priceEarnedCents:'320000',actualCostEarnedCents:'880000',forecastEarnedCents:'0',measurementAdjustmentCents:'0',billingEffectCents:'-500000',netMovementCents:'700000'});
    assert.equal(v.movements.retainedIncludedCents,'50000');assert.equal(v.tied,true);
    const k=randomUUID(),cmd=saveRollforward(s),e=wipSaved(await f.post(f.R,cmd,k));assert.deepEqual((await f.post(f.R,cmd,k)).json().event,e);assert.equal((await f.getRoll()).canSave,false);
    await f.recordBill(billingLine({kind:'credit',documentKey:'OCT-CORR',billingDate:'2025-10-10',grossCents:'-100000',retainedCents:'-10000'}));wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));
    await f.decidePosition(await f.preparePosition());const changed=await f.getRoll();assert.equal(changed.sourceCurrent,false);assert.equal(changed.candidate.opening.positionCents,'-200000');
    assert.equal(changed.candidate.effects.netMovementCents,'600000');wipSaved(await f.post(f.R,saveRollforward(changed)));
    assert.deepEqual((await f.get(f.R+'/revisions/1')).json().event,e);assert.equal((await financeManifest(f.db.pool,f.writer)).wipPeriodRollforwardEvents?.length,2);
  }finally{await f.close();}
});
test('policy transitions and approved ceilings retain the actual measurement effect separately from raw price and cost attribution',()=>{
  const opening={cutoff:'2025-10-31',method:'cost_to_cost',position:{sha256:'a'},positionCents:'-300',earnedCents:'3200',grossBilledCents:'3500',retainedIncludedCents:'350',signedPriceCents:'10000',eligibleActualCents:'32',eligibleForecastCents:'100'};
  const point={...opening,cutoff:'2025-11-30',method:'point_in_time_acceptance',position:{sha256:'b'},positionCents:'-1500',earnedCents:'2000',eligibleActualCents:null,eligibleForecastCents:null};
  const mixed=rollforwardCalculation(opening,point);assert.equal(mixed.effects.measurementAdjustmentCents,'-1200');assert.equal(mixed.movements.eligibleActualCents,null);
  const ceiling={...opening,position:{sha256:'c'},positionCents:'6500',earnedCents:'10000',eligibleActualCents:'160'};const capped=rollforwardCalculation(opening,ceiling);
  assert.equal(capped.effects.actualCostEarnedCents,'12800');assert.equal(capped.effects.measurementAdjustmentCents,'-6000');assert.equal(capped.effects.netMovementCents,'6800');assert.equal(capped.tied,true);
});
