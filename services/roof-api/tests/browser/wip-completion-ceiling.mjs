import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {makePublishedForecast,enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {openMeasurement,acceptMeasurement,locateStaffCutoff} from './wip-measurement-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCompletionCeiling(page,fixture){
  const forecast=await makePublishedForecast(page,fixture,{labor:'-15000.00'});
  const price=await openAndSavePriceBridge(page,fixture,forecast.setup);
  const measurement=await openMeasurement(page,fixture,forecast.setup);
  const {area,path,cutoff}=measurement,ceilingPath=path+'/completion-ceiling';
  const ceiling=area.getByRole('region',{name:'Completion ceiling review',exact:true});
  const report=await readOnClick(page,ceilingPath,button(ceiling,'Open completion ceiling review'));
  assert.deepEqual([report.candidate.eligibleActualCents,report.candidate.eligibleForecastCents,report.candidate.excessActualCents,
    report.candidate.rawProgressBasisPoints,report.candidate.rawEarnedCents,report.candidate.ceilingCents,report.candidate.excessEarnedCents],
    ['3200000','2000000','1200000','16000','16000000','10000000','6000000']);
  assert.equal(measurement.report.canPrepare,false);
  await ceiling.getByText('160.00%',{exact:true}).first().waitFor();
  assert.equal(await button(ceiling,'Save completion ceiling decision').count(),0);
  let decision;
  const reference='Controller support C-412, signed price and forecast comparison';
  const evidenceSha=createHash('sha256').update(reference).digest('hex');
  await withClaimReviewer(page,fixture,async staff=>{
    const cutoffPanel=await locateStaffCutoff(staff,cutoff);
    const earned=cutoffPanel.getByRole('region',{name:'Earned work measurement',exact:true});
    await button(earned,'Open earned work measurement').click();
    const review=earned.getByRole('region',{name:'Completion ceiling review',exact:true});
    await button(review,'Open completion ceiling review').click();
    await review.getByRole('combobox',{name:'Ceiling decision',exact:true}).selectOption('apply_contract_ceiling');
    for(const [label,value] of [['Ceiling decision date',cutoff],['Ceiling decision reason','Apply the signed $100,000 ceiling to the 160% cost calculation.'],
      ['External evidence reference',reference],['Evidence SHA-256',evidenceSha]])
      await review.getByLabel(label,{exact:true}).fill(value);
    decision=(await savedCommand(staff,ceilingPath,()=>button(review,'Save completion ceiling decision').click())).event;
  },'earned-ceiling-controller',navigateToCollectionJob);
  assert.notEqual(decision.actor,forecast.event.actor);
  const capped=await readOnClick(page,path,button(area,'Refresh earned work measurement'));
  assert.equal(capped.candidate.earnedCents,'10000000');
  assert.equal(capped.candidate.rawEarnedCents,'16000000');
  const accepted=await acceptMeasurement(page,fixture,measurement,{subject:'capped-earned-reviewer',reason:'Prepare the measurement using the controller’s documented signed ceiling.',
    reviewReason:'Verified the signed ceiling and the uncapped 160% calculation independently.'});
  assert.equal(accepted.accepted.data.earnedCents,'10000000');
  await button(area,'Open measurement event '+accepted.accepted.revision).click();
  const saved=area.getByRole('region',{name:'Historical earned work measurement',exact:true});
  const applied=await readOnClick(page,ceilingPath+'/revisions/'+decision.revision,button(saved,'Open applied ceiling decision'));
  assert.equal(applied.event.sha256,decision.sha256);
  const later=await enterPublishedForecast(page,forecast.area,forecast.path,{labor:'-10000.00',reason:'Revised estimated credits leave $25,000 of eligible final cost.'});
  const newer=await readOnClick(page,path,button(area,'Refresh earned work measurement'));
  assert.equal(newer.candidate.position.forecast.sha256,later.sha256);
  assert.equal(newer.candidate.rawProgressBasisPoints,'12800');assert.equal(newer.canPrepare,false);
  assert.equal(newer.accepted.sha256,accepted.accepted.sha256);
  const reopened=area.getByRole('region',{name:'Completion ceiling review',exact:true});
  const refresh=button(reopened,'Refresh completion ceiling review');
  await readOnClick(page,ceilingPath,refresh.or(button(reopened,'Open completion ceiling review')));
  const old=await readOnClick(page,ceilingPath+'/revisions/'+decision.revision,button(reopened,'Open ceiling decision '+decision.revision));
  assert.equal(old.event.sha256,decision.sha256);
  const original=reopened.getByRole('article',{name:'Ceiling decision edition '+decision.revision,exact:true});
  await original.getByText(evidenceSha,{exact:true}).waitFor();
  const oldForecast=await readOnClick(page,forecast.path+'/revisions/1',button(original,'Open ceiling forecast edition'));
  assert.equal(oldForecast.event.sha256,forecast.event.sha256);
  const oldPrice=await readOnClick(page,price.path+'/revisions/1',button(original,'Open ceiling price edition'));
  assert.equal(oldPrice.event.sha256,price.event.sha256);
  console.log('P7KJ signed-in Chromium showed 160% raw progress, $12,000 of excess cost and $60,000 above the signed price. A controller documented the $100,000 ceiling and a separate reviewer accepted the capped measurement. The retained decision still opened its original evidence after the forecast changed.');
}
