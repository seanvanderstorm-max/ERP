import assert from 'node:assert/strict';
import {approvePrice,captureEdition,createCustomerEdition,downloadEdition,openCustomerEditions} from './amendment-edition-fixture.mjs';
import {savePricing} from './amendment-price-fixture.mjs';
import {inspectAmendment} from './amendment-review-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCustomerEditions(page,fixture){
  const state=await createCustomerEdition(page,fixture),first=state.edition;
  const firstBytes=await downloadEdition(page,state.editions,first);
  const customerText=await page.evaluate(html=>new DOMParser().parseFromString(html,'text/html').body.textContent,firstBytes.toString('utf8'));
  for(const fact of [state.title,'Synthetic estimate customer','Add a vent opening','Deduct unused original flashing','Quote an optional roof vent cover','$35.00','$16.00']){
    assert.ok(customerText.includes(fact),'Customer edition must show '+fact);
  }
  for(const privateValue of [state.priced.pricing.note,state.approval.review.note,state.base.reviewNote,
    state.supplement.record.id,state.supplement.linked.event.id,state.supplement.sources.carrier.sourceReference]){
    assert.ok(!firstBytes.toString('utf8').includes(privateValue),'Internal source details appeared in the customer edition');
  }
  await state.pricing.getByRole('button',{name:/^(Open|Refresh) amendment pricing$/}).click();
  await button(state.pricing,'Revise amendment pricing').click();
  await state.pricing.getByLabel('Price amount 1',{exact:true}).fill('49.00');
  const fresh=await savePricing(page,state.pricing,state,state.draft,'Internal update after the first edition.');
  assert.equal(fresh.pricing.totals.netChangeCents,'4400');
  await inspectAmendment(page,state.area,state);
  const pending=await openCustomerEditions(state.area);
  assert.equal(await button(pending,'Save customer-facing edition').count(),0);
  assert.deepEqual(await downloadEdition(page,pending,first),firstBytes);
  const approval=await approvePrice(page,fixture,state,fresh,'second-presentation-reviewer');
  const {editions,edition:second}=await captureEdition(page,state,approval);
  assert.equal(second.revision,2);assert.notEqual(second.contentSha256,first.contentSha256);
  const later=await downloadEdition(page,editions,second);
  assert.ok(later.toString('utf8').includes('$44.00'));
  assert.deepEqual(await downloadEdition(page,editions,first),firstBytes);
  console.log('P7HY signed-in Chromium downloaded the original customer-facing $35 change, verified its byte length and SHA-256, excluded internal notes and source IDs, and confirmed the original bytes remained identical after approval and issuance of a separate $44 edition.');
}
