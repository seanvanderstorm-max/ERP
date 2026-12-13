import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastRange,verifiedForecastComparison} from '../src/lib/wip-forecast-comparison.mjs';
import {forecastPath} from '../src/lib/wip-forecast.mjs';
import {costCategories} from '../src/lib/wip-cost-inventory.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1)},day='2026-11-01',range={from:1,to:3};
const pin=n=>({id:id(n+1),revision:n,sha256:String(n).repeat(64),apiPath:forecastPath(job,day)+'/revisions/'+n});
const zero={actualCents:'0',eligibleActualCents:'0',commitmentCents:'0',eligibleCommitmentCents:'0',remainingEstimateCents:'0',eligibleRemainingEstimateCents:'0',toCompleteCents:'0',eligibleToCompleteCents:'0',forecastCents:'0',eligibleForecastCents:'0'};
const effects={actualCents:'0',commitmentCents:'0',estimateCents:'0',overlapCents:'0'}, flat={effects,eligibleEffects:effects,forecastChangeCents:'0',eligibleForecastChangeCents:'0'};
const editions=[1,2,3].map(n=>({...pin(n),actor:'controller',createdAt:day+'T12:00:00Z',reason:[null,'Crew estimate increased','Supplier and labor reassessed'][n-1]}));
const input={format:'roofus-wip-forecast-revision-comparison-v1',jobId:job.id,cutoff:day,from:pin(1),to:pin(3),fromTotals:zero,toTotals:{...zero,overlapCents:'0',eligibleOverlapCents:'0'},editions,
  categories:Object.keys(costCategories).map(category=>{const orig={category,...zero,basis:'No outstanding work'},to={...orig,overlapCents:'0',eligibleOverlapCents:'0'};return {
    category,changed:category==='labor',from:orig,to,...flat,reasons:category==='labor'?[{revision:2,reason:editions[1].reason,basis:'Temporary work'},{revision:3,reason:editions[2].reason,basis:orig.basis}]:[]};}),totals:flat};
const envelope=async body=>({comparison:{...body,sha256:await handoffReportHash(body)},financialEffect:'none'});
test('compares old forecast shapes with explicit zero overlap, including offsetting interim estimates',async()=>{
  assert.ok(await verifiedForecastComparison(await envelope(input),job,day,range));
  const changed=structuredClone(input);changed.categories[0].reasons[1].reason='From a different edition';
  assert.equal(await verifiedForecastComparison(await envelope(changed),job,day,range),false);
  const dishonest=structuredClone(input);dishonest.totals.effects.estimateCents='100';
  assert.equal(await verifiedForecastComparison(await envelope(dishonest),job,day,range),false);
});
test('edition selection permits older large ranges and protects restricted evidence',async()=>{
  assert.deepEqual(forecastRange('2','5003',5005),{from:2,to:5003});assert.throws(()=>forecastRange('4','3',5));assert.throws(()=>forecastRange('2','6',5));
  assert.ok(await verifiedForecastComparison({financialEffect:'none',comparison:null,restricted:true},job,day,range));
});
