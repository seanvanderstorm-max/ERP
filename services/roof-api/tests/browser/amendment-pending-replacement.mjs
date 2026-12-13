import assert from 'node:assert/strict';
import {createVerifiedCustomerSignature,openDecisions} from './amendment-signature-fixture.mjs';
import {customerResponse,separateProposal} from './amendment-customer-responses.mjs';
import {approvePrice,captureEdition,downloadEdition} from './amendment-edition-fixture.mjs';
import {openPresentationReceipts} from './amendment-receipt-fixture.mjs';
import {savePricing} from './amendment-price-fixture.mjs';
import {inspectAmendment} from './amendment-review-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

async function replacePresentation(page,state,receipts,source,signer,reason){
  await button(receipts,'Replace pending presentation').click();
  await receipts.getByLabel('Recipient name',{exact:true}).fill(signer);
  await receipts.getByLabel('Intended customer signer',{exact:true}).fill(signer);
  await receipts.getByRole('combobox',{name:'Presentation channel',exact:true}).selectOption('mail');
  await receipts.getByLabel('Presentation evidence reference',{exact:true}).fill('Synthetic receipt for replacement '+source.revision);
  await receipts.getByLabel('Presentation replacement reason',{exact:true}).fill(reason);
  const {event}=await savedCommand(page,state.path+'/'+state.draft.amendmentId+'/presentations',
    ()=>button(receipts,'Save replacement presentation').click());
  assert.equal(event.replacesPresentation.sha256,source.sha256);assert.equal(event.contentSha256,state.edition.contentSha256);
  assert.equal(event.intendedSigner,signer);assert.equal(event.replacementReason,reason);
  const article=receipts.getByRole('article',{name:'Presentation receipt '+event.revision,exact:true});
  await article.getByText(reason,{exact:false}).waitFor();
  await article.getByText('Replaces presentation receipt '+source.revision,{exact:false}).waitFor();
  return event;
}
export async function verifyPendingReplacement(page,fixture){
  const signed=await createVerifiedCustomerSignature(page,fixture);
  const pending=await separateProposal(page,fixture,signed);
  const first=pending.receipt,newSigner='Morgan Rivera';
  const changed=await replacePresentation(page,pending,pending.receipts,first,newSigner,'Customer named Morgan to decide on this edition.');
  assert.equal(changed.editionId,first.editionId);
  const panel=await openDecisions(pending.area);
  const terms='Remove the attic opening and issue an eight-dollar credit.';
  const counter=await customerResponse(page,{...pending,receipt:changed},panel,'counteroffer',
    {respondent:newSigner,reference:'Synthetic written customer response 4107',terms,amount:'-8.00'});
  await button(panel,'Accept counter terms for revision').click();
  await panel.getByLabel('Counter terms acceptance note',{exact:true}).fill('Prepare the credit for a new customer decision.');
  const {event:accepted}=await savedCommand(page,pending.path+'/'+pending.draft.amendmentId+'/customer-decisions',
    ()=>button(panel,'Confirm counter terms for revision').click());
  assert.equal(accepted.counteroffer.sha256,counter.sha256);
  const pricing=pending.pricing;
  await pricing.getByRole('button',{name:/^(Open|Refresh) amendment pricing$/}).click();
  await button(pricing,'Revise amendment pricing').click();
  await pricing.getByRole('checkbox',{name:'Use accepted counter terms',exact:true}).check();
  await pricing.getByRole('combobox',{name:'Price kind 1',exact:true}).selectOption('deduction');
  await pricing.getByLabel('Price description 1',{exact:true}).fill('Customer credit for removed attic opening');
  await pricing.getByLabel('Price amount 1',{exact:true}).fill('8.00');
  const corrected=await savePricing(page,pricing,pending,pending.draft,'Repriced against the accepted customer counter.');
  assert.equal(corrected.pricing.totals.netChangeCents,'-800');
  const approval=await approvePrice(page,fixture,pending,corrected,'counter-edition-reviewer');
  const next={...pending,approval,...await captureEdition(page,pending,approval)};
  assert.notEqual(next.edition.contentSha256,pending.edition.contentSha256);
  const updatedBytes=await downloadEdition(page,next.editions,next.edition);
  assert.ok(updatedBytes.toString('utf8').includes(terms),'Customer copy is missing the agreed counteroffer terms');
  const receipts=await openPresentationReceipts(next.area);
  const replaced=await replacePresentation(page,next,receipts,changed,newSigner,'New signed-off credit sent for customer review.');
  assert.notEqual(replaced.editionId,first.editionId);assert.equal(replaced.decisionStatus,'pending');
  const newDecisions=await openDecisions(next.area);
  await newDecisions.getByText('Pending customer decision',{exact:true}).first().waitFor();
  await newDecisions.getByText('Pending presentation replaced',{exact:false}).first().waitFor();
  await inspectAmendment(page,signed.area,signed);
  const fixed=await openPresentationReceipts(signed.area);
  await fixed.getByRole('article',{name:'Presentation receipt 1',exact:true}).waitFor();
  assert.equal(await button(fixed,'Replace pending presentation').count(),0);
  const signedDecisions=await openDecisions(signed.area);
  const original=signedDecisions.getByRole('article',{name:'Customer decision revision '+signed.verified.revision,exact:true});
  await original.getByText(signed.edition.contentSha256,{exact:false}).waitFor();
  await original.getByText(signed.signed.version.sha256,{exact:false}).waitFor();
  console.log('P7IC signed-in Chromium recorded a signer-only replacement, bound accepted counter terms to a newly reviewed credit edition, and presented those exact bytes while preserving the original signed decision and both checksums on a separate amendment.');
}
