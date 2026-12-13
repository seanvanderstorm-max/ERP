import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {uploadDocument} from '../../dist/src/documents/service.js';
import {openAmendments} from './customer-amendment-fixture.mjs';
import {downloadEdition} from './amendment-edition-fixture.mjs';
import {createPresentationReceipt,saveReceipt} from './amendment-receipt-fixture.mjs';
import {inspectAmendment} from './amendment-review-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function openDecisions(area){
  const decisions=area.getByRole('region',{name:'Customer signature evidence',exact:true});
  await decisions.getByRole('button',{name:/^(Open|Refresh) customer decisions$/}).click();
  return decisions;
}
async function signedFixturePdf(page,fixture,state){
  const html=await downloadEdition(page,state.editions,state.edition);
  const printPage=await page.context().newPage();
  let bytes;
  try{
    await printPage.setContent(html.toString('utf8'));
    await printPage.evaluate(note=>{
      const p=document.createElement('p');p.textContent=note;document.body.append(p);
    },'Synthetic signed-copy fixture. Alex Rivera signed on '+state.receipt.presentedDate+'.');
    bytes=await printPage.pdf({format:'Letter'});
  }finally{await printPage.close();}
  const {result}=await uploadDocument(fixture.db.pool,fixture.ctx,
    {jobId:fixture.claim.jobId,key:randomUUID(),filename:'customer-signed-amendment.pdf',mediaType:'application/pdf',bytes},
    {scanner:{name:'synthetic-browser-only',scan:async()=>'clean'}});
  assert.equal(result.version.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.notEqual(result.version.sha256,state.edition.contentSha256);
  return result;
}
export async function createVerifiedCustomerSignature(page,fixture,{secondReceipt=false,onPresented,onObserved}={}){
  const state=await createPresentationReceipt(page,fixture);
  if(secondReceipt)await saveReceipt(page,state,state.receipts,{recipient:'Casey Rivera',channel:'mail',reference:'Synthetic delivery log 2097'});
  const signed=await signedFixturePdf(page,fixture,state);
  if(onPresented)await onPresented(state);
  const decisions=await openDecisions(state.area);
  const endpoint=state.path+'/'+state.draft.amendmentId+'/customer-decisions';
  await button(decisions,'Record customer signature evidence').click();
  await decisions.getByRole('combobox',{name:'Presented edition receipt',exact:true}).selectOption(state.receipt.id);
  const signer=decisions.getByLabel('Customer signature name',{exact:true});
  if(await signer.inputValue()!=='Alex Rivera')await signer.fill('Alex Rivera');
  await decisions.getByLabel('Customer signing date',{exact:true}).fill(state.receipt.presentedDate);
  await decisions.getByRole('combobox',{name:'Signature evidence source',exact:true}).selectOption('job_document');
  await decisions.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(signed.document.id);
  await decisions.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(signed.version.id);
  const {event:observed}=await savedCommand(page,endpoint,()=>button(decisions,'Save observed signature').click());
  assert.equal(observed.decisionStatus,'awaiting_verification');
  assert.equal(observed.presentation.id,state.receipt.id);assert.equal(observed.presentation.sha256,state.receipt.sha256);
  assert.equal(observed.edition.contentSha256,state.edition.contentSha256);
  assert.equal(observed.evidence.sha256,signed.version.sha256);
  assert.equal(await button(decisions,'Review signature evidence').count(),0);
  if(onObserved)await onObserved(state);
  let verified;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const area=await openAmendments(reviewer);
    await inspectAmendment(reviewer,area,state);
    const check=await openDecisions(area);
    await button(check,'Review signature evidence').click();
    await check.getByLabel('Signature review note',{exact:true}).fill('Matched the named signer and signed copy to the actual presented edition.');
    verified=(await savedCommand(reviewer,endpoint,()=>button(check,'Verify customer signature').click())).event;
    await check.getByText('Signed',{exact:true}).first().waitFor();
  },'independent-signature-reviewer');
  assert.equal(verified.decisionStatus,'signed');assert.notEqual(verified.actor,observed.actor);
  return {...state,signed,decisions,observed,verified};
}
