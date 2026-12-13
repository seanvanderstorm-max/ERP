import assert from 'node:assert/strict';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {makePublishedForecast} from './wip-forecast-fixture.mjs';
import {openMeasurement,acceptMeasurement,locateStaffCutoff} from './wip-measurement-fixture.mjs';
import {makeReconciledBilling} from './wip-billing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function acceptCurrentPosition(page,fixture,setup,{subject='position-controller',reason,reviewReason}){
  const {cutoff}=setup.assignment,path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/positions/'+cutoff;
  const region=panel=>panel.getByRole('region',{name:'Contract position',exact:true}),area=region(setup.panel);
  const report=await readOnClick(page,path,button(area,'Open contract position').or(button(area,'Refresh contract position')));
  await area.getByRole('textbox',{name:'Position preparation reason',exact:true}).fill(reason);
  const {event:prepared}=await savedCommand(page,path,()=>button(area,'Prepare contract position').click());
  let accepted;
  await withClaimReviewer(page,fixture,async staff=>{
    const review=region(await locateStaffCutoff(staff,cutoff));
    await button(review,'Open contract position').click();
    await review.getByRole('textbox',{name:'Position review reason',exact:true}).fill(reviewReason);
    accepted=(await savedCommand(staff,path,()=>button(review,'Accept contract position').click())).event;
  },subject,navigateToCollectionJob);
  assert.notEqual(prepared.actor,accepted.actor);
  const reviewed=await readOnClick(page,path,button(area,'Refresh contract position'));
  assert.equal(reviewed.accepted.sha256,accepted.sha256);
  return {area,path,report,reviewed,prepared,accepted};
}

export async function makeAcceptedPosition(page,fixture,{cutoff,setup}={}){
  const forecast=await makePublishedForecast(page,fixture,{cutoff,setup,labor:'65000.00'});
  const price=await openAndSavePriceBridge(page,fixture,forecast.setup);
  const measurement=await openMeasurement(page,fixture,forecast.setup);
  const earned=await acceptMeasurement(page,fixture,measurement,{subject:'position-earned-reviewer',
    reason:'Measure $32,000 of eligible crew work against the $100,000 signed price and final forecast.',
    reviewReason:'Verified labor, forecast and the signed contract price independently.'});
  const billing=await makeReconciledBilling(page,fixture,{setup:forecast.setup});
  const position=await acceptCurrentPosition(page,fixture,forecast.setup,{reason:'Reconcile accepted earned work to the cumulative billing edition.',
    reviewReason:'Checked accepted $32,000 earned and gross $35,000 billings, including retainage once.'});
  return {...position,setup:forecast.setup,cutoff:forecast.cutoff,forecast,price,measurement,earned,billing};
}
