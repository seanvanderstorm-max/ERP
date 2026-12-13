import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {afterToday} from './collection-promise-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {makePublishedForecast,enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyForecastLossReview(page,fixture){
  const f=await makePublishedForecast(page,fixture,{labor:'85000.00'}),price=await openAndSavePriceBridge(page,fixture,f.setup);
  assert.equal(price.event.data.closingCents,'10000000');assert.equal(f.event.totals.forecastCents,'12000000');
  const path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/loss-reviews/'+f.cutoff;
  const area=f.setup.panel.getByRole('region',{name:'Forecast loss review',exact:true});
  const start=await readOnClick(page,path,button(area,'Open forecast loss review'));
  assert.equal(start.candidate.exposureCents,'2000000');
  async function proof(area,note,ref){
    await area.getByRole('textbox',{name:'Loss review reason',exact:true}).fill(note);
    await area.getByLabel('External evidence reference',{exact:true}).fill(ref);
    await area.getByLabel('Evidence SHA-256',{exact:true}).fill(createHash('sha256').update(ref).digest('hex'));
  }
  await button(area,'Route forecast loss').click();
  await area.getByLabel('Loss review owner',{exact:true}).fill('Texas controller');
  await area.getByLabel('Loss routed date',{exact:true}).fill(f.cutoff);
  await area.getByLabel('Loss review due date',{exact:true}).fill(afterToday(5));
  await proof(area,'Expected extra crew days exceed the signed price.','Original forecast loss report 025');
  const {event:route}=await savedCommand(page,path,()=>button(area,'Save loss routing').click());
  assert.ok(JSON.stringify(route).includes(price.event.sha256));assert.ok(JSON.stringify(route).includes(f.event.sha256));
  let decision;
  await withClaimReviewer(page,fixture,async staff=>{
    const queue=staff.getByRole('region',{name:'Forecast loss queue',exact:true});
    await queue.getByRole('combobox',{name:'Loss queue branch',exact:true}).selectOption(fixture.ctx.branchIds[0]);
    await queue.getByRole('combobox',{name:'Loss queue status',exact:true}).selectOption('open');
    await button(queue,'Find forecast losses').click();await button(queue,'Open loss review').click();
    const work=staff.getByRole('region',{name:'Forecast loss review',exact:true});
    await work.or(queue.getByRole('alert')).first().waitFor();
    if(!await work.count())throw Error('Opening the routed loss from the branch queue failed: '+await queue.getByRole('alert').innerText());
    await button(work,'Record loss disposition').click();
    await work.getByRole('combobox',{name:'Loss disposition',exact:true}).selectOption('refer_for_accounting_review');
    await work.getByLabel('Loss review date',{exact:true}).fill(f.cutoff);
    await proof(work,'Controller referred the verified exposure for accounting review.','Controller loss memorandum 026');
    decision=(await savedCommand(staff,path,()=>button(work,'Save loss disposition').click())).event;
    assert.notEqual(decision.actor,route.actor);
  },'independent-loss-controller',async staff=>{
    await button(staff.getByRole('navigation',{name:'Main navigation',exact:true}),'Jobs').click();
    await button(staff,'Forecast loss queue').click();
  });
  const cleared=await enterPublishedForecast(page,f.area,f.path,{labor:'45000.00',reason:'A corrected crew estimate restores the expected margin.'});
  assert.equal(cleared.totals.forecastCents,'8000000');
  const report=await readOnClick(page,path,button(area,'Refresh forecast loss review'));
  assert.ok(report.candidate===null||report.candidate.exposureCents==='0');
  const retained=report.items.find(i=>i.lossId===route.lossId);assert.ok(retained);
  assert.equal(retained.status,'reviewed');assert.equal(retained.routing.sha256,route.sha256);assert.equal(retained.review.sha256,decision.sha256);
  await button(area,'Open loss event '+route.revision).click();
  await area.getByText(/Original forecast loss report 025/).first().waitFor();
  console.log('P7KG signed-in Chromium routed a $20,000 exposure to the branch controller. A separate reviewer recorded the disposition and its evidence. A subsequent profitable forecast cleared the current exposure and retained the original $120,000 forecast, routing and decision.');
}
