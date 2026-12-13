import assert from 'node:assert/strict';
import {makePublishedForecast,enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyForecastOverlap(page,fixture){
  const state=await makePublishedForecast(page,fixture,{materialEstimate:'5000.00'}),{area,path,event:initial}=state;
  await area.getByRole('region',{name:'Saved cost forecast edition 1',exact:true}).waitFor();
  assert.equal(initial.totals.forecastCents,'8500000');
  const row='PO-730 · 1',why='The remaining estimate includes $1,500 of the same ordered roofing panels.';
  const revised=await enterPublishedForecast(page,area,path,{reason:'Remove the order amount already included in the materials estimate.',materialEstimate:'5000.00',beforeSave:async()=>{
    await button(area,'Review commitment overlap').click();await button(area,'Browse commitments for overlap').click();
    await button(area,'Include overlap '+row).click();
    await area.getByLabel('Overlapping amount '+row,{exact:true}).fill('3000.01');
    await area.getByLabel('Eligible overlapping amount '+row,{exact:true}).fill('1500.00');
    await area.getByRole('textbox',{name:'Overlap basis '+row,exact:true}).fill(why);
    await button(area,'Save cost forecast').click();await area.getByRole('alert').waitFor();
    assert.equal(await area.getByRole('region',{name:'Saved cost forecast edition 2',exact:true}).count(),0);
    await area.getByLabel('Overlapping amount '+row,{exact:true}).fill('1500.00');
  }});
  assert.equal(revised.previousSha256,initial.sha256);assert.equal(revised.overlaps.length,1);
  assert.ok(JSON.stringify(revised.overlaps[0]).includes(state.verified.sha256));
  const material=revised.categories.find(c=>c.category==='materials'),t=revised.totals;
  assert.deepEqual([material.commitmentCents,material.remainingEstimateCents,material.overlapCents,material.eligibleOverlapCents,material.toCompleteCents],
    ['300000','500000','150000','150000','650000']);
  assert.deepEqual([t.overlapCents,t.eligibleOverlapCents,t.forecastCents,t.eligibleForecastCents],['150000','150000','8350000','8350000']);
  const saved=area.getByRole('region',{name:'Saved cost forecast edition 2',exact:true});await saved.waitFor();
  await saved.getByText(why,{exact:false}).first().waitFor();
  await area.getByLabel('Forecast edition to open',{exact:true}).fill('1');
  const old=await readOnClick(page,path+'/revisions/1',button(area,'Open cost forecast edition'));
  assert.equal(old.event.sha256,initial.sha256);assert.equal(old.event.categories.find(c=>c.category==='materials').toCompleteCents,'800000');
  await area.getByRole('region',{name:'Historical cost forecast',exact:true}).getByText(initial.sha256,{exact:true}).waitFor();
  console.log('P7KC signed-in Chromium rejected an overlap above the $3,000 open order and removed the documented $1,500 included in a $5,000 material estimate. Materials to complete fell from $8,000 to $6,500; the original $85,000 forecast and revised $83,500 forecast remain inspectable.');
}
