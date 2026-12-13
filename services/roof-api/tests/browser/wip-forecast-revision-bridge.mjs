import assert from 'node:assert/strict';
import {makePublishedForecast,enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyForecastRevisionBridge(page,fixture){
  const state=await makePublishedForecast(page,fixture,{materialEstimate:'5000.00'}),{area,path,event:first}=state;
  await area.getByRole('region',{name:'Saved cost forecast edition 1',exact:true}).waitFor();
  const reasonB='Crew foreman added two thousand dollars of labor after verifying the remaining deck work.';
  const second=await enterPublishedForecast(page,area,path,{labor:'47000.00',materialEstimate:'5000.00',reason:reasonB});
  await area.getByRole('region',{name:'Saved cost forecast edition 2',exact:true}).waitFor();
  const reasonC='Updated takeoff reduced remaining material estimates by one thousand dollars.';
  const third=await enterPublishedForecast(page,area,path,{labor:'47000.00',materialEstimate:'4000.00',reason:reasonC});
  await area.getByRole('region',{name:'Saved cost forecast edition 3',exact:true}).waitFor();
  assert.deepEqual([first,second,third].map(e=>e.totals.forecastCents),['8500000','8700000','8600000']);
  await area.getByLabel('Earlier forecast edition',{exact:true}).fill('1');
  await area.getByLabel('Later forecast edition',{exact:true}).fill('3');
  const {comparison:c}=await readOnClick(page,path+'/compare',button(area,'Compare forecast editions'));
  assert.equal(c.from.sha256,first.sha256);assert.equal(c.to.sha256,third.sha256);
  assert.deepEqual([c.fromTotals.forecastCents,c.toTotals.forecastCents,c.totals.forecastChangeCents,c.totals.eligibleForecastChangeCents],['8500000','8600000','100000','100000']);
  const changes=Object.fromEntries(c.categories.map(v=>[v.category,v.forecastChangeCents]));
  assert.equal(changes.labor,'200000');assert.equal(changes.materials,'-100000');
  assert.equal(c.categories.reduce((n,v)=>n+BigInt(v.forecastChangeCents),0n),BigInt(c.totals.forecastChangeCents));
  assert.deepEqual(c.totals.effects,{actualCents:'0',commitmentCents:'0',estimateCents:'100000',overlapCents:'0'});
  const labor=c.categories.find(v=>v.category==='labor'),materials=c.categories.find(v=>v.category==='materials');
  assert.equal(labor.effects.estimateCents,'200000');assert.equal(materials.effects.estimateCents,'-100000');
  assert.ok(labor.reasons.some(v=>v.reason===reasonB&&v.revision===2));
  assert.ok(materials.reasons.some(v=>v.reason===reasonC&&v.revision===3));
  const rendered=area.getByRole('region',{name:'Forecast revision comparison',exact:true});
  await rendered.getByText(reasonB,{exact:false}).first().waitFor();await rendered.getByText(reasonC,{exact:false}).first().waitFor();
  for(const event of [first,third]){
    const exact=await readOnClick(page,path+'/revisions/'+event.revision,button(rendered,'Open compared forecast '+event.revision));
    assert.equal(exact.event.sha256,event.sha256);
    await rendered.getByRole('region',{name:'Saved cost forecast edition '+event.revision,exact:true}).getByText(event.sha256,{exact:true}).waitFor();
  }
  console.log('P7KD signed-in Chromium compared forecast editions 1 and 3 across an intermediate review. Additional labor of $2,000 and a $1,000 material reduction reconciled the $85,000 opening forecast to $86,000, with both reasons and the original editions available.');
}
