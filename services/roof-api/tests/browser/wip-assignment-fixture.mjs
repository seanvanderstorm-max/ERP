import {assignWipScope} from './wip-obligation-fixture.mjs';
import {approvedWipPolicy} from './wip-policy-review-fixture.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {afterToday} from './collection-promise-fixture.mjs';
import {factsPanel} from './wip-contract-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function openAssignmentPanel(page){
  await navigateToCollectionJob(page);const facts=factsPanel(page);await button(facts,'Open contract facts').click();
  return facts.getByRole('region',{name:'WIP policy assignment',exact:true});
}
export async function assignAtCutoff(page,fixture,area,policy,cutoff){
  await area.getByLabel('Workpaper cutoff date',{exact:true}).fill(cutoff);
  await button(area,'Open WIP cutoff').click();
  await button(area,'Browse branch policy families').click();
  await area.getByRole('combobox',{name:'Policy family to assign',exact:true}).selectOption(policy.event.policyId);
  await button(area,'Check approved policy for cutoff').click();
  const base='/v1/jobs/'+fixture.job.id+'/wip-workpaper/assignments',path=base+'/'+cutoff;
  const {event}=await savedCommand(page,path,()=>button(area,'Assign policy to cutoff').click());
  return {event,cutoff,path,base};
}
export async function createWipAssignment(page,fixture,{cutoff=afterToday(0),signedDate=afterToday(-8),policyOptions={},separateFlashing=false}={}){
  const work=await assignWipScope(page,fixture,{signedDate,separateFlashing});
  const policy=await approvedWipPolicy(page,fixture,{effective:signedDate,...policyOptions});
  const panel=await openAssignmentPanel(page);
  const assignment=await assignAtCutoff(page,fixture,panel,policy,cutoff);
  return {work,policy,panel,assignment};
}
