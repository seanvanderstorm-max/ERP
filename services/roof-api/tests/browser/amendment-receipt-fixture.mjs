import assert from 'node:assert/strict';
import {createCustomerEdition} from './amendment-edition-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function openPresentationReceipts(area){
  const receipts=area.getByRole('region',{name:'Customer presentation receipts',exact:true});
  await receipts.getByRole('button',{name:/^(Open|Refresh) presentation receipts$/}).click();
  return receipts;
}
export async function saveReceipt(page,state,receipts,{recipient,channel,reference}){
  await button(receipts,'Record observed presentation').click();
  await receipts.getByLabel('Recipient name',{exact:true}).fill(recipient);
  const signer=receipts.getByLabel('Intended customer signer',{exact:true});
  if(await signer.inputValue()!=='Alex Rivera')await signer.fill('Alex Rivera');
  const date=await receipts.getByLabel('Presentation date',{exact:true}).inputValue();
  assert.match(date,/^\d{4}-\d{2}-\d{2}$/);
  await receipts.getByRole('combobox',{name:'Presentation channel',exact:true}).selectOption(channel);
  await receipts.getByLabel('Presentation evidence reference',{exact:true}).fill(reference);
  const {event}=await savedCommand(page,state.path+'/'+state.draft.amendmentId+'/presentations',()=>button(receipts,'Save presentation receipt').click());
  assert.equal(event.editionId,state.edition.id);assert.equal(event.contentSha256,state.edition.contentSha256);
  assert.equal(event.recipientName,recipient);assert.equal(event.intendedSigner,'Alex Rivera');assert.equal(event.presentedDate,date);
  assert.equal(event.channel,channel);assert.equal(event.decisionStatus,'pending');assert.equal(event.financialEffect,'none');
  return event;
}
export async function createPresentationReceipt(page,fixture){
  const state=await createCustomerEdition(page,fixture),receipts=await openPresentationReceipts(state.area);
  const receipt=await saveReceipt(page,state,receipts,{recipient:'Alex Rivera',channel:'email',reference:'Synthetic sent-message 1041'});
  return {...state,receipts,receipt};
}
