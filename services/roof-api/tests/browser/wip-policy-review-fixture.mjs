import {navigateWipPolicies,prepareWipPolicy} from './wip-policy-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function openPolicyReview(panel){
  await button(panel,'Open policy review').click();
  return panel.getByRole('region',{name:'Policy approval and eligibility',exact:true});
}
export async function reviewWipPolicy(page,fixture,state,{decision='approve',subject='independent-finance-reviewer',reason='Validated the stated method, costs, and effective window.'}={}){
  let saved;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const panel=reviewer.getByRole('region',{name:'WIP recognition policies',exact:true});
    await button(panel,'Open policy '+state.name).click();
    const review=await openPolicyReview(panel);
    await review.getByRole('textbox',{name:'Policy review reason',exact:true}).fill(reason);
    saved=(await savedCommand(reviewer,state.path+'/reviews',()=>button(review,decision==='approve'?'Approve policy edition':'Return policy edition').click())).event;
  },subject,navigateWipPolicies);
  return saved;
}
export async function approvedWipPolicy(page,fixture,options){
  const policy=await prepareWipPolicy(page,fixture,options);
  return {...policy,approval:await reviewWipPolicy(page,fixture,policy)};
}
