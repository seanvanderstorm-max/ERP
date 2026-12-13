import assert from 'node:assert/strict';
import {prepareWipPolicy} from './wip-policy-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyWipPolicyVersions(page,fixture){
  const state=await prepareWipPolicy(page,fixture),{panel,path}=state;
  await button(panel,'Revise policy').click();
  await panel.getByRole('combobox',{name:'Recognition method',exact:true}).selectOption('point_in_time_acceptance');
  await panel.getByRole('combobox',{name:'Cost treatment 1',exact:true}).selectOption('review_required');
  await panel.getByRole('textbox',{name:'Rule wording 1',exact:true}).fill('Review crew labor against the signed customer acceptance notice.');
  await panel.getByLabel('Policy source reference',{exact:true}).fill('Controller memorandum WIP-5');
  await panel.getByRole('textbox',{name:'Policy revision reason',exact:true}).fill('Proposed a separate acceptance-based recognition policy.');
  const {event:second}=await savedCommand(page,path,()=>button(panel,'Save policy edition').click());
  assert.equal(second.previousSha256,state.event.sha256);
  await panel.getByLabel('Earlier policy revision',{exact:true}).fill('1');
  await panel.getByLabel('Later policy revision',{exact:true}).fill('2');
  await button(panel,'Compare policy editions').click();
  const comparison=panel.getByRole('region',{name:'Policy edition comparison',exact:true});
  await comparison.getByText(/Review crew labor against the signed customer acceptance notice/).waitFor();
  await comparison.getByText(/Include direct installed roofing crew labor/).waitFor();
  await button(panel,'View policy history').click();
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path+'/revisions/1'),
    button(panel,'Open policy revision 1').click()]);
  const original=(await r.json()).event;
  assert.equal(original.sha256,state.event.sha256);assert.equal(original.data.method,'cost_to_cost');
  assert.equal(original.data.reviewDate,state.review);assert.equal(original.data.effectiveDate,state.effective);
  assert.equal(original.data.rules.find(i=>i.code==='CREW').treatment,'eligible');
  assert.equal(second.data.method,'point_in_time_acceptance');assert.equal(second.data.rules.find(i=>i.code==='CREW').treatment,'review_required');
  console.log('P7JP signed-in Chromium created a branch policy before the first customer or job, compared a proposed acceptance-based revision against cost-to-cost, and reopened the earlier eligibility rules, effective date and review window.');
}
