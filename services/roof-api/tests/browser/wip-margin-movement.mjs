import assert from 'node:assert/strict';
import {makePublishedForecast,enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {recordSignedJobChange,verifySignedJobChange} from './wip-change-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyMarginMovement(page,fixture){
  const f=await makePublishedForecast(page,fixture),{area:forecast,setup}=f;
  const opening=await openAndSavePriceBridge(page,fixture,setup);
  const change=await recordSignedJobChange(page,fixture,{ref:'CO-M08',amount:'8000.00',description:'Customer approved additional edge flashing.',privateDocument:true});
  const approved=await verifySignedJobChange(page,fixture,change);
  await readOnClick(page,opening.path,button(opening.panel,'Refresh approved price bridge'));
  await opening.panel.getByLabel('Price bridge revision reason',{exact:true}).fill('Capture the independently verified flashing change.');
  const {event:closing}=await savedCommand(page,opening.path,()=>button(opening.panel,'Save approved price bridge').click());
  await opening.panel.getByRole('region',{name:'Saved price bridge edition 2',exact:true}).waitFor();
  const forecast2=await enterPublishedForecast(page,forecast,f.path,{labor:'47000.00',reason:'Allow another $2,000 for flashing labor.'});
  await forecast.getByRole('region',{name:'Saved cost forecast edition 2',exact:true}).waitFor();
  const area=setup.panel.getByRole('region',{name:'Margin movement',exact:true}),path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/margin-movement';
  await button(area,'Load margin editions').click();
  for(const [name,n] of [['Earlier price edition',1],['Earlier forecast edition',1],['Later price edition',2],['Later forecast edition',2]])
    await area.getByLabel(name,{exact:true}).fill(String(n));
  const {comparison:c}=await readOnClick(page,path,button(area,'Compare margin movement'));
  assert.deepEqual([c.from.priceCents,c.from.forecastCents,c.from.marginCents,c.to.priceCents,c.to.forecastCents,c.to.marginCents,c.marginChangeCents],
    ['10000000','8000000','2000000','10800000','8200000','2600000','600000']);
  assert.deepEqual([c.from.price.sha256,c.from.forecast.sha256,c.to.price.sha256,c.to.forecast.sha256],[opening.event.sha256,f.event.sha256,closing.sha256,forecast2.sha256]);
  const amount=text=>area.getByText(text,{exact:true}).locator('xpath=following-sibling::dd[1]');
  assert.match(await amount('Signed price effect').innerText(),/\$8,?000\.00/);
  assert.match(await amount('Forecast cost effect').innerText(),/−\$2,?000\.00/);
  const p=await readOnClick(page,opening.path+'/revisions/2',button(area,'Open later margin price'));
  assert.equal(p.event.sha256,closing.sha256);assert.ok(p.event.data.changes.some(v=>v.sha256===approved.sha256));
  const old=await readOnClick(page,f.path+'/revisions/1',button(area,'Open earlier margin forecast'));
  assert.equal(old.event.sha256,f.event.sha256);assert.equal(old.event.totals.forecastCents,'8000000');
  await area.getByRole('region',{name:'Saved cost forecast edition 1',exact:true}).getByText(f.event.sha256,{exact:true}).waitFor();
  console.log('P7KE signed-in Chromium reconciled the estimated margin from $20,000 to $26,000: $8,000 from an independently verified signed change, less $2,000 of forecast cost. The source price bridge and earlier cost forecast reopened at their original checksums.');
}
