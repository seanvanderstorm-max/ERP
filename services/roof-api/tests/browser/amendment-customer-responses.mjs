import assert from 'node:assert/strict';
import {openDecisions} from './amendment-signature-fixture.mjs';
import {createPresentationReceipt,openPresentationReceipts,saveReceipt} from './amendment-receipt-fixture.mjs';
import {approvePrice,captureEdition} from './amendment-edition-fixture.mjs';
import {allocateRoofLine,openPricedAmendment,fillPriceLine,savePricing} from './amendment-price-fixture.mjs';
import {reportEditionSubmission,recordDecision} from './supplement-line-allocations.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function separateProposal(page,fixture,first){
  await button(first.area,'Draft customer amendment').click();
  await first.area.getByRole('combobox',{name:'Supplement edition',exact:true}).selectOption(first.supplement.saved.edition.id);
  const title='Optional roof opening';
  await first.area.getByLabel('Amendment title').fill(title);await first.area.getByLabel('Amendment description').fill('A separate opening for customer decision.');
  const {event:draft}=await savedCommand(page,first.path,()=>button(first.area,'Save amendment draft').click());
  const state={...first,title,draft};
  const pricing=await openPricedAmendment(page,state,draft);
  await button(pricing,'Prepare amendment pricing').click();await fillPriceLine(pricing,1,'OPTIONAL','Optional attic opening','9.00');
  await allocateRoofLine(pricing,1,state,'8.00');
  const priced=await savePricing(page,pricing,state,draft,'Independent nine dollar proposal.');
  const approval=await approvePrice(page,fixture,state,priced,'another-presentation-reviewer');
  Object.assign(state,{pricing,priced,approval},await captureEdition(page,state,approval));
  const receipts=await openPresentationReceipts(state.area);
  const receipt=await saveReceipt(page,state,receipts,{recipient:'Alex Rivera',channel:'mail',reference:'Synthetic mail register 3107'});
  return {...state,receipts,receipt};
}

export async function customerResponse(page,state,panel,action,fields){
  const isCounter=action==='counteroffer';
  await button(panel,isCounter?'Record customer counteroffer':'Record customer decline').click();
  await panel.getByRole('combobox',{name:'Presented edition receipt',exact:true}).selectOption(state.receipt.id);
  await panel.getByLabel('Respondent name',{exact:true}).fill(fields.respondent??'Alex Rivera');
  await panel.getByLabel('Customer response date',{exact:true}).fill(state.receipt.presentedDate);
  await panel.getByLabel('Customer response reference',{exact:true}).fill(fields.reference);
  if(isCounter){
    await panel.getByLabel('Proposed terms',{exact:true}).fill(fields.terms);
    await panel.getByLabel('Proposed net change',{exact:true}).fill(fields.amount);
  }
  const path=state.path+'/'+state.draft.amendmentId+'/customer-decisions';
  const {event}=await savedCommand(page,path,()=>button(panel,isCounter?'Save customer counteroffer':'Save customer decline').click());
  assert.equal(event.presentation.sha256,state.receipt.sha256);assert.equal(event.edition.contentSha256,state.edition.contentSha256);
  assert.equal(event.financialEffect,'none');
  return event;
}

export async function verifyCustomerResponses(page,fixture){
  const state=await createPresentationReceipt(page,fixture);
  const carrierReg=await reportEditionSubmission(page,fixture,state.supplement);
  const carrier=await recordDecision(page,carrierReg.register,carrierReg.path,1,'18.00');
  const sibling=await separateProposal(page,fixture,state);
  const declinePanel=await openDecisions(sibling.area);
  const declined=await customerResponse(page,sibling,declinePanel,'decline',{reference:'Synthetic customer letter 3142'});
  assert.equal(declined.decisionStatus,'declined');
  await declinePanel.getByText('Declined',{exact:true}).first().waitFor();
  const firstPrices=await openPricedAmendment(page,state,state.draft);
  await button(firstPrices,'Revise amendment pricing').click();
  await firstPrices.getByText('Submitted $20.00 · Committed elsewhere $0.00 · Available $20.00',{exact:true}).waitFor();
  await button(firstPrices,'Cancel price entry').click();
  const panel=await openDecisions(state.area);
  const carriers=panel.getByRole('region',{name:'Carrier determinations for this edition',exact:true});
  await carriers.getByText(/\$18\.00/).first().waitFor();
  const terms='Keep existing flashing and give the customer an eight-dollar credit.';
  const counter=await customerResponse(page,state,panel,'counteroffer',{reference:'Synthetic customer email 3190',terms,amount:'-8.00'});
  assert.equal(counter.decisionStatus,'counteroffer_pending');assert.equal(counter.proposedNetCents,'-800');
  await panel.getByText('Counteroffer pending',{exact:true}).first().waitFor();
  const old=panel.getByRole('article',{name:'Customer decision revision '+counter.revision,exact:true});
  await old.getByText(terms,{exact:false}).waitFor();
  await button(panel,'Accept counter terms for revision').click();
  await panel.getByLabel('Counter terms acceptance note',{exact:true}).fill('Prepare a new edition containing the credit for the customer to consider.');
  const {event:accepted}=await savedCommand(page,state.path+'/'+state.draft.amendmentId+'/customer-decisions',
    ()=>button(panel,'Confirm counter terms for revision').click());
  assert.equal(accepted.decisionStatus,'counter_accepted_awaiting_edition');assert.equal(accepted.financialEffect,'none');
  assert.equal(accepted.counteroffer.sha256,counter.sha256);assert.equal(accepted.proposedNetCents,'-800');
  await panel.getByText('Counter terms accepted for a revised edition',{exact:true}).first().waitFor();
  assert.equal(await panel.getByText('Signed',{exact:true}).count(),0);
  await carriers.getByText(/\$18\.00/).first().waitFor();
  const response=await page.request.get(new URL(carrierReg.path,page.url()).href);
  assert.equal(response.status(),200);const liveCarrier=await response.json();
  assert.equal(liveCarrier.latest.sha256,carrier.sha256);assert.equal(liveCarrier.latest.approvedCents,'1800');
  console.log('P7IB signed-in Chromium recorded a decline on one customer proposal and a negative counteroffer on another, preserved the separate $18 carrier approval, and confirmed that accepting the customer’s terms for drafting kept a new customer edition and signature outstanding.');
}
