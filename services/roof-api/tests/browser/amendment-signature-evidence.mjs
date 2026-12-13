import assert from 'node:assert/strict';
import {createVerifiedCustomerSignature,openDecisions} from './amendment-signature-fixture.mjs';
import {openAmendments} from './customer-amendment-fixture.mjs';
import {inspectAmendment} from './amendment-review-fixture.mjs';
import {openPresentationReceipts} from './amendment-receipt-fixture.mjs';
import {openPricedAmendment,savePricing} from './amendment-price-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {reopenSavedClaim} from './scope-source-entry.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifySignatureEvidence(page,fixture){
  let peer;
  async function checkLock(area){
    const pricing=area.getByRole('region',{name:'Amendment pricing',exact:true});
    await pricing.getByRole('button',{name:/^(Open|Refresh) amendment pricing$/}).click();
    await pricing.getByText('Pricing is locked while signature evidence is under review or signed.',{exact:true}).waitFor();
    assert.equal(await button(pricing,'Revise amendment pricing').count(),0);
  }
  async function checkPeerCapacity(state,committed,available){
    const pricing=await openPricedAmendment(page,state,peer);
    await button(pricing,'Prepare amendment pricing').click();
    await pricing.getByRole('combobox',{name:'Source line 1',exact:true}).selectOption(state.supplement.linked.event.id+'|RF');
    await pricing.getByText('Submitted $20.00 · Committed elsewhere $'+committed+' · Available $'+available,{exact:true}).waitFor();
  }
  const state=await createVerifiedCustomerSignature(page,fixture,{secondReceipt:true,
    onPresented:async current=>{
      await inspectAmendment(page,current.area,current);
      const pricing=current.pricing;
      await pricing.getByRole('button',{name:/^(Open|Refresh) amendment pricing$/}).click();
      await button(pricing,'Revise amendment pricing').click();
      await pricing.getByLabel('Price amount 1',{exact:true}).fill('49.00');
      await pricing.getByLabel('Source allocation 1',{exact:true}).fill('17.00');
      const latest=await savePricing(page,pricing,current,current.draft,'Unpresented working change with a larger source allocation.');
      assert.equal(latest.pricing.totals.netChangeCents,'4400');
      await button(current.area,'Draft customer amendment').click();
      await current.area.getByRole('combobox',{name:'Supplement edition',exact:true}).selectOption(current.supplement.saved.edition.id);
      await current.area.getByLabel('Amendment title').fill('Independent customer upgrade');
      await current.area.getByLabel('Amendment description').fill('Another change on the same source line for capacity review.');
      peer=(await savedCommand(page,current.path,()=>button(current.area,'Save amendment draft').click())).event;
      await checkPeerCapacity(current,'17.00','3.00');
      await inspectAmendment(page,current.area,current);
    },
    onObserved:current=>checkLock(current.area)
  });
  assert.deepEqual(state.verified.evidence,state.observed.evidence);
  assert.equal(state.verified.signerName,'Alex Rivera');assert.equal(state.verified.customerId,fixture.customerId);
  assert.equal(state.verified.presentation.revision,1);assert.equal(state.verified.financialEffect,'none');
  await reopenSavedClaim(page);
  const area=await openAmendments(page);await inspectAmendment(page,area,state);
  const decisions=await openDecisions(area);
  const event=decisions.getByRole('article',{name:'Customer decision revision '+state.verified.revision,exact:true});
  await event.getByText(state.verified.reviewNote,{exact:false}).waitFor();
  const text=await event.innerText();
  for(const fact of [state.edition.contentSha256,state.signed.document.id,state.signed.version.id,state.signed.version.sha256,
    state.verified.signedDate,state.verified.signerName])assert.ok(text.includes(fact),'Verified decision lost '+fact);
  const receipts=await openPresentationReceipts(area);
  await receipts.getByRole('article',{name:'Presentation receipt 1',exact:true}).waitFor();
  assert.equal(await button(receipts,'Record observed presentation').count(),0);
  await checkLock(area);
  await checkPeerCapacity({...state,area},'12.00','8.00');
  console.log('P7IA signed-in Chromium independently verified the signed PDF against the original of two deliveries, locked pricing during review and after signing, and restored the correct $8 source balance based on the $12 signed allocation despite a newer, unpresented $17 working allocation.');
}
