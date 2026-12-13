import assert from 'node:assert/strict';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {factsPanel} from './wip-contract-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function locateStaffCutoff(staff,cutoff){
  const facts=factsPanel(staff);
  await button(facts,'Open contract facts').click();
  const panel=facts.getByRole('region',{name:'WIP policy assignment',exact:true});
  await panel.getByLabel('Workpaper cutoff date',{exact:true}).fill(cutoff);
  await button(panel,'Open WIP cutoff').click();
  return panel;
}

export async function openMeasurement(page,fixture,setup){
  const cutoff=setup.assignment.cutoff,path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/measurements/'+cutoff;
  const area=setup.panel.getByRole('region',{name:'Earned work measurement',exact:true});
  const report=await readOnClick(page,path,button(area,'Open earned work measurement'));
  return {area,path,report,cutoff};
}

export async function acceptMeasurement(page,fixture,measurement,{reason,reviewReason,subject}){
  const {area,path,cutoff}=measurement;
  await area.getByLabel('Measurement preparation reason',{exact:true}).fill(reason);
  const {event:prepared}=await savedCommand(page,path,()=>button(area,'Prepare earned work measurement').click());
  let accepted;
  await withClaimReviewer(page,fixture,async staff=>{
    const panel=await locateStaffCutoff(staff,cutoff);
    const review=panel.getByRole('region',{name:'Earned work measurement',exact:true});
    await readOnClick(staff,path,button(review,'Open earned work measurement'));
    await review.getByLabel('Measurement review reason',{exact:true}).fill(reviewReason);
    accepted=(await savedCommand(staff,path,()=>button(review,'Accept earned work measurement').click())).event;
  },subject,navigateToCollectionJob);
  assert.notEqual(accepted.actor,prepared.actor);
  const report=await readOnClick(page,path,button(area,'Refresh earned work measurement'));
  return {accepted,prepared,report};
}
