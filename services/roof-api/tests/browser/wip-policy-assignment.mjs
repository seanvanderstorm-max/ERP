import assert from 'node:assert/strict';
import {createWipAssignment,assignAtCutoff,openAssignmentPanel} from './wip-assignment-fixture.mjs';
import {navigateWipPolicies} from './wip-policy-fixture.mjs';
import {reviewWipPolicy} from './wip-policy-review-fixture.mjs';
import {afterToday} from './collection-promise-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPolicyAssignment(page,fixture){
  const yesterday=afterToday(-1),today=afterToday(0),s=await createWipAssignment(page,fixture,{cutoff:yesterday});
  const library=await navigateWipPolicies(page);await button(library,'Open policy '+s.policy.name).click();await button(library,'Revise policy').click();
  await library.getByLabel('Policy effective date',{exact:true}).fill(today);
  await library.getByRole('textbox',{name:'Rule wording 1',exact:true}).fill('Include documented roofing crew labor after approval by the site supervisor.');
  await library.getByRole('textbox',{name:'Policy revision reason',exact:true}).fill('Effective today, the source requires a job supervisor sign-off.');
  const {event:next}=await savedCommand(page,s.policy.path,()=>button(library,'Save policy edition').click());
  const approval=await reviewWipPolicy(page,fixture,s.policy,{subject:'replacement-policy-reviewer'});
  const area=await openAssignmentPanel(page);
  const current=await assignAtCutoff(page,fixture,area,s.policy,today);
  for(const digest of [next.sha256,approval.sha256,s.work.assignment.sha256])assert.ok(JSON.stringify(current.event).includes(digest));
  await button(area,'Browse saved WIP cutoffs').click();
  await button(area,'Open cutoff '+yesterday).click();
  await area.getByLabel('Assignment edition to open',{exact:true}).fill('1');
  const [res]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===s.assignment.path+'/revisions/1'),button(area,'Open assignment edition').click()]);
  const original=(await res.json()).event;assert.equal(original.sha256,s.assignment.event.sha256);
  for(const digest of [s.policy.event.sha256,s.policy.approval.sha256,s.work.event.sha256,s.work.assignment.sha256])assert.ok(JSON.stringify(original).includes(digest));
  await area.getByRole('button',{name:'Open assignment sources',exact:true}).last().click();
  await area.getByText(/Include direct installed roofing crew labor/).last().waitFor();
  console.log('P7JR signed-in Chromium assigned two independently approved policy editions on adjoining cutoffs and reopened the original assignment with its precise signed contract facts, work obligations and original cost rules.');
}
