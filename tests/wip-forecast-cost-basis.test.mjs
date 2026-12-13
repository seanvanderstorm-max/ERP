import test from 'node:test';
import assert from 'node:assert/strict';
import {progressBps,displayBasisPoints,verifiedCostBasis} from '../src/lib/wip-forecast-cost-basis.mjs';
import {costCategories} from '../src/lib/wip-cost-inventory.mjs';
import {forecastPath} from '../src/lib/wip-forecast.mjs';
import {classPath} from '../src/lib/wip-cost-classification.mjs';
import {policyPath} from '../src/lib/wip-policy.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},cutoff='2026-10-01',h='a'.repeat(64);
const pin=path=>({id:id(4),revision:1,sha256:h,apiPath:path+'/revisions/1'}),forecast=pin(forecastPath(j,cutoff)),classification=pin(classPath(j,cutoff)),policyId=id(5),
 policy={...pin(policyPath(j.branchId)+'/'+policyId),policyId,method:'cost_to_cost'},categories=Object.keys(costCategories).map(category=>({category,basis:'Checked job costs.'}));
const e={...forecast,classification,adjustment:null,commitments:[],categories,totals:{actualCents:'3200000',eligibleActualCents:'3200000',eligibleForecastCents:'0',forecastCents:'8000000'}};
const body={format:'roofus-wip-cost-basis-v1',jobId:j.id,cutoff,forecast,classification,adjustment:null,policy,method:'cost_to_cost',grossActualCents:'3200000',grossForecastCents:'8000000',
  eligibleActualCents:'3200000',eligibleForecastCents:'0',progressBasisPoints:null,canMeasure:false,exceptions:[{code:'zero_eligible_forecast',severity:'blocking',message:'A positive eligible forecast is required.',amountCents:'0'}],
  categories:categories.map(c=>({...c,actualSources:[],commitments:[],overlaps:[],adjustments:[]}))};
const wrap=async v=>({financialEffect:'none',assessment:{...v,sha256:await handoffReportHash(v)}});
test('an otherwise positive gross forecast cannot authorize progress against a zero eligible denominator',async()=>{
  assert.ok(await verifiedCostBasis(await wrap(body),j,cutoff,e));assert.equal(displayBasisPoints(null),'Unavailable');
  assert.equal(await verifiedCostBasis(await wrap({...body,progressBasisPoints:'4000',canMeasure:true}),j,cutoff,e),false);
  assert.equal(await verifiedCostBasis(await wrap({...body,exceptions:[{...body.exceptions[0],amountCents:'8000000'}]}),j,cutoff,e),false);
});
test('retains unbounded, cent-accurate progress and rejects negative eligible actual or forecast',()=>{
  assert.equal(displayBasisPoints(progressBps('3200000','8000000')),'40.00%');assert.equal(displayBasisPoints(progressBps('999','800')),'124.88%');
  assert.equal(progressBps('0','1'),'0');assert.equal(progressBps('-1','8000'),null);assert.equal(progressBps('20','-5'),null);assert.equal(progressBps('20','0'),null);
});
