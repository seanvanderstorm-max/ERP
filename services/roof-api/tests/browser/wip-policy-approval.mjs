import assert from 'node:assert/strict';
import {prepareWipPolicy} from './wip-policy-fixture.mjs';
import {openPolicyReview,reviewWipPolicy} from './wip-policy-review-fixture.mjs';
import {afterToday} from './collection-promise-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPolicyApproval(page,fixture){
  const policy=await prepareWipPolicy(page,fixture,{review:afterToday(3)});
  let review=await openPolicyReview(policy.panel);
  await review.getByRole('region',{name:'Selected policy review',exact:true}).waitFor();
  assert.equal(await button(review,'Approve policy edition').count(),0);
  const approved=await reviewWipPolicy(page,fixture,policy);
  async function check(date,revision){
    await review.getByLabel('Policy eligibility cutoff',{exact:true}).fill(date);
    await review.getByLabel('Policy edition to inspect',{exact:true}).fill(String(revision));
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===policy.path+'/reviews'),
      button(review,'Check policy eligibility').click()]);assert.equal(r.status(),200,await r.text());return r.json();
  }
  const lastDay=await check(afterToday(3),1);assert.equal(lastDay.effective.policy.sha256,policy.event.sha256);assert.equal(lastDay.effective.review.sha256,approved.sha256);
  const expired=await check(afterToday(4),1);assert.equal(expired.selected.status,'expired');assert.equal(expired.effective,null);
  await button(policy.panel,'Revise policy').click();
  await policy.panel.getByRole('combobox',{name:'Recognition method',exact:true}).selectOption('point_in_time_acceptance');
  await policy.panel.getByRole('textbox',{name:'Policy revision reason',exact:true}).fill('Submit an acceptance-based policy for independent review.');
  const {event:second}=await savedCommand(page,policy.path,()=>button(policy.panel,'Save policy edition').click());
  const returned=await reviewWipPolicy(page,fixture,policy,{decision:'return',subject:'second-finance-reviewer',reason:'Specify whose sign-off establishes acceptance before using this method.'});
  if(await button(policy.panel,'Open policy review').count())review=await openPolicyReview(policy.panel);
  const res=await check(afterToday(1),2);assert.equal(res.selected.policy.sha256,second.sha256);assert.equal(res.selected.review.sha256,returned.sha256);
  assert.equal(res.selected.status,'returned');assert.equal(res.selected.eligibleForCutoff,false);
  assert.equal(res.effective.policy.sha256,policy.event.sha256);assert.equal(res.effective.review.sha256,approved.sha256);
  const picked=review.getByRole('region',{name:'Selected policy review',exact:true});
  await picked.getByText(/Specify whose sign-off establishes acceptance/).waitFor();
  console.log('P7JQ signed-in Chromium independently approved a branch policy through its inclusive review date, verified expiry the next day and returned a successor while the earlier approved edition remained effective at its own cutoff.');
}
