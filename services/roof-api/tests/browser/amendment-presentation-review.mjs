import assert from 'node:assert/strict';
import {createPricedAmendment,savePricing} from './amendment-price-fixture.mjs';
import {openAmendments} from './customer-amendment-fixture.mjs';
import {inspectAmendment,reviewPrice} from './amendment-review-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyAmendmentReview(page,fixture){
  const state=await createPricedAmendment(page,fixture);
  await state.area.getByText('Awaiting independent review',{exact:false}).first().waitFor();
  assert.equal(await button(state.area,'Review amendment for presentation').count(),0);
  async function reprice(amount,note){
    await inspectAmendment(page,state.area,state);
    const reload=state.pricing.getByRole('button',{name:/^(Open|Refresh) amendment pricing$/});
    await reload.click();
    await button(state.pricing,'Revise amendment pricing').click();
    await state.pricing.getByLabel('Price amount 1',{exact:true}).fill(amount);
    const changed=await savePricing(page,state.pricing,state,state.draft,note);
    assert.equal(changed.status,'draft');assert.equal(changed.review??null,null);
    return changed;
  }
  let returned,approved,corrected;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const reviewArea=await openAmendments(reviewer);
    returned=await reviewPrice(reviewer,state,reviewArea,state.priced,'return','Please include the cost of the second roof penetration.');
    assert.equal(returned.status,'returned');
    corrected=await reprice('43.00','Included both approved roof penetrations.');
    approved=await reviewPrice(reviewer,state,reviewArea,corrected,'approve','Two penetrations and the corrected net quote have been checked.');
    assert.equal(approved.status,'approved_for_presentation');assert.equal(approved.pricing.totals.netChangeCents,'3800');
  },'independent-presentation-reviewer');
  const changed=await reprice('47.00','Material field change after approval, pending another independent review.');
  assert.equal(changed.pricing.totals.netChangeCents,'4200');
  await state.area.getByText('Awaiting independent review',{exact:false}).first().waitFor();
  await button(state.area,'View amendment history').click();
  const history=state.area.getByRole('region',{name:'Amendment revision history',exact:true});
  for(const [event,price] of [[returned,state.priced],[approved,corrected]]){
    const article=history.getByRole('article',{name:'Amendment revision '+event.revision,exact:true});
    await article.getByText(event.review.note,{exact:false}).waitFor();
    assert.ok((await article.innerText()).includes(price.sha256),'Earlier review must identify the exact price snapshot');
  }
  console.log('P7HX signed-in Chromium checked that the preparer could not approve their own prices, had an independent reviewer return and then approve the corrected $38 change, and verified a later $42 proposal needed fresh review while both original decisions remained accessible.');
}
