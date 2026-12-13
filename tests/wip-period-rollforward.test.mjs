import test from 'node:test';
import assert from 'node:assert/strict';
import {positionPath} from '../src/lib/wip-contract-position.mjs';
import {measurementPath} from '../src/lib/wip-earned-work-measurement.mjs';
import {forecastPath} from '../src/lib/wip-forecast.mjs';
import {bridgePath} from '../src/lib/wip-price-bridge.mjs';
import {validRollforwardBasis,rollforwardCommand} from '../src/lib/wip-period-rollforward.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},h='a'.repeat(64);
const pin=(path,n)=>({id:id(n),revision:n,sha256:h,apiPath:path+'/revisions/'+n});
const edge=(day)=>({cutoff:day,method:'cost_to_cost',position:pin(positionPath(j,day),2),price:pin(bridgePath(j,day),1),forecast:pin(forecastPath(j,day),1),measurement:pin(measurementPath(j,day),2),
  earnedCents:'3200000',grossBilledCents:'3500000',retainedIncludedCents:'350000',positionCents:'-300000',signedPriceCents:'10000000',eligibleActualCents:'3200000',eligibleForecastCents:'10000000'});
const opening=edge('2026-09-30'),closing={...edge('2026-10-31'),signedPriceCents:'11000000',eligibleActualCents:'4000000',earnedCents:'4400000',grossBilledCents:'4000000',retainedIncludedCents:'400000',positionCents:'400000'};
const effects={priceEarnedCents:'320000',actualCostEarnedCents:'880000',forecastEarnedCents:'0',measurementAdjustmentCents:'0',billingEffectCents:'-500000',netMovementCents:'700000'};
const movements={signedPriceCents:'1000000',eligibleActualCents:'800000',eligibleForecastCents:'0',earnedCents:'1200000',grossBilledCents:'500000',retainedIncludedCents:'50000'};
const data={currency:'USD',kind:'period_movement',opening,closing,effects,movements,tied:true},sign=async v=>({...v,sha256:await handoffReportHash(v)});
test('the accepted closing position reconciles to its genuine preceding period',async()=>{
  const basis=await sign(data);assert.ok(await validRollforwardBasis(basis,j,closing.cutoff));
  assert.equal(rollforwardCommand({canSave:true,candidate:basis,revision:0,sha256:null},'Source review').candidateSha256,basis.sha256);
  assert.equal(await validRollforwardBasis(await sign({...data,effects:{...effects,billingEffectCents:'500000'}}),j,closing.cutoff),false);
  assert.equal(await validRollforwardBasis(await sign({...data,movements:{...movements,retainedIncludedCents:'0'}}),j,closing.cutoff),false);
});
test('the first cutoff uses its actual close as the opening anchor, including when no cost method applies',async()=>{
  const point={...opening,method:'point_in_time_acceptance',eligibleActualCents:null,eligibleForecastCents:null,forecast:null,measurement:null};
  const zero=o=>Object.fromEntries(Object.keys(o).map(k=>[k,'0']));
  const first={...data,kind:'opening_anchor',opening:point,closing:point,effects:zero(effects),movements:{...zero(movements),eligibleActualCents:null,eligibleForecastCents:null}};
  assert.ok(await validRollforwardBasis(await sign(first),j,point.cutoff));
  assert.equal(await validRollforwardBasis(await sign({...first,opening:{...point,positionCents:'0'}}),j,point.cutoff),false);
});
