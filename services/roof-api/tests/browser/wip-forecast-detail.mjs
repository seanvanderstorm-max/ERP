import assert from 'node:assert/strict';
import {makePublishedForecast} from './wip-forecast-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyForecastDetail(page,fixture){
  const {event,classification,current,area,path,verified}=await makePublishedForecast(page,fixture);
  const t=event.totals;
  assert.deepEqual([t.actualCents,t.eligibleActualCents,t.commitmentCents,t.eligibleCommitmentCents,t.remainingEstimateCents,t.toCompleteCents,t.forecastCents,t.eligibleForecastCents],
    ['3200000','3200000','300000','300000','4500000','4800000','8000000','8000000']);
  assert.equal(event.categories.length,6);const materials=event.categories.find(c=>c.category==='materials'),labor=event.categories.find(c=>c.category==='labor');
  assert.equal(materials.commitmentCents,'300000');assert.equal(materials.remainingEstimateCents,'0');assert.equal(labor.remainingEstimateCents,'4500000');
  assert.equal(current.basis.classification.sha256,classification.event.sha256);assert.ok(JSON.stringify(event).includes(verified.sha256));
  const old=await readOnClick(page,path+'/revisions/1',button(area,'Open cost forecast edition'));
  assert.equal(old.event.sha256,event.sha256);assert.deepEqual(old.event.totals,t);
  const history=area.getByRole('region',{name:'Historical cost forecast',exact:true});
  await button(history,'Open forecast commitment PO-730 · 1').click();
  await history.getByText('Vendor open order statement PO-730',{exact:false}).first().waitFor();
}
