import assert from 'node:assert/strict';
import {createAmendmentDraft} from './customer-amendment-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function openPricedAmendment(page,state,draft){
  await button(state.area,'Open amendment '+draft.title).click();
  const detail=state.area.getByRole('region',{name:'Customer amendment detail',exact:true});
  await detail.getByRole('heading',{name:draft.title,exact:true}).waitFor();
  const pricing=state.area.getByRole('region',{name:'Amendment pricing',exact:true});
  await button(pricing,'Open amendment pricing').click();
  return pricing;
}
export async function fillPriceLine(pricing,n,code,description,amount){
  await pricing.getByLabel('Price code '+n,{exact:true}).fill(code);
  await pricing.getByLabel('Price description '+n,{exact:true}).fill(description);
  await pricing.getByLabel('Price amount '+n,{exact:true}).fill(amount);
}
export async function allocateRoofLine(pricing,n,state,amount){
  await pricing.getByRole('combobox',{name:'Source line '+n,exact:true}).selectOption(state.supplement.linked.event.id+'|RF');
  await pricing.getByLabel('Source allocation '+n,{exact:true}).fill(amount);
}
export async function savePricing(page,pricing,state,draft,note){
  await pricing.getByLabel('Pricing note',{exact:true}).fill(note);
  const {event}=await savedCommand(page,state.path+'/'+draft.amendmentId+'/pricing',()=>button(pricing,'Save amendment pricing').click());
  return event;
}
export async function createPricedAmendment(page,fixture){
  const state=await createAmendmentDraft(page,fixture);
  const pricing=await openPricedAmendment(page,state,state.draft);
  await button(pricing,'Prepare amendment pricing').click();
  await fillPriceLine(pricing,1,'VENT','Add a vent opening','40.00');
  await allocateRoofLine(pricing,1,state,'12.00');
  await button(pricing,'Add deduction').click();
  await fillPriceLine(pricing,2,'CREDIT','Deduct unused original flashing','5.00');
  await button(pricing,'Add alternate').click();
  await fillPriceLine(pricing,3,'OPTION','Quote an optional roof vent cover','16.00');
  const priced=await savePricing(page,pricing,state,state.draft,'Compare base scope to the replacement proposal.');
  assert.deepEqual(priced.pricing.totals,{additionsCents:'4000',deductionsCents:'500',alternatesCents:'1600',netChangeCents:'3500'});
  return {...state,pricing,priced};
}
