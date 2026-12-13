import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPricedAmendment} from './amendment-price-fixture.mjs';
import {openAmendments} from './customer-amendment-fixture.mjs';
import {inspectAmendment,reviewPrice} from './amendment-review-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function approvePrice(page,fixture,state,price,subject){
  let approval;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const area=await openAmendments(reviewer);
    approval=await reviewPrice(reviewer,state,area,price,'approve','Internal pricing review confirmed the exact proposed change.');
  },subject);
  return approval;
}
export async function openCustomerEditions(area){
  const editions=area.getByRole('region',{name:'Customer-facing amendment editions',exact:true});
  const load=editions.getByRole('button',{name:/^(Open|Refresh) customer-facing editions$/});
  await load.click();return editions;
}
export async function captureEdition(page,state,approval){
  await inspectAmendment(page,state.area,state);
  const editions=await openCustomerEditions(state.area);
  const path=state.path+'/'+state.draft.amendmentId+'/customer-editions';
  const {event}=await savedCommand(page,path,()=>button(editions,'Save customer-facing edition').click());
  assert.equal(event.approvalSha256,approval.sha256);assert.equal(event.pricedSha256,approval.review.reviewedSha256);
  return {editions,edition:event};
}
export async function createCustomerEdition(page,fixture){
  const state=await createPricedAmendment(page,fixture);
  const approval=await approvePrice(page,fixture,state,state.priced,'independent-presentation-reviewer');
  return {...state,approval,...await captureEdition(page,state,approval)};
}
export async function downloadEdition(page,editions,edition){
  const article=editions.getByRole('article',{name:'Customer-facing edition '+edition.revision,exact:true});
  await article.getByText(edition.contentSha256,{exact:false}).waitFor();
  const [file]=await Promise.all([page.waitForEvent('download'),button(article,'Download customer-facing edition '+edition.revision).click()]);
  assert.equal(file.suggestedFilename(),edition.filename);
  const stream=await file.createReadStream(),chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  const bytes=Buffer.concat(chunks);
  assert.equal(bytes.length,edition.byteLength);assert.equal(createHash('sha256').update(bytes).digest('hex'),edition.contentSha256);
  return bytes;
}
