import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {uploadDocument} from '../../dist/src/documents/service.js';
import {makeReviewedSupplement,savedCommand} from './reviewed-supplement-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function addSignedDocument(fixture,previous=null){
  const revision=previous?2:1;
  const payload={jobId:fixture.claim.jobId,key:randomUUID(),filename:'signed-roof-agreement-v'+revision+'.pdf',mediaType:'application/pdf',
    bytes:Buffer.from('%PDF-1.7\nSynthetic roofing contract evidence, edition '+revision+'; customer Alex Rivera.\n%%EOF\n')};
  if(previous)Object.assign(payload,{documentId:previous.document.id,expectedRevision:previous.document.revision});
  return (await uploadDocument(fixture.db.pool,fixture.ctx,payload,
    {scanner:{name:'synthetic-browser-only',scan:async()=>'clean'}})).result;
}

export async function openAmendments(page){
  const changeOrders=page.getByRole('tab',{name:'Change Orders',exact:true});
  if(await changeOrders.isVisible())await changeOrders.click();
  else await button(page,'Open change orders in Contracts').click();
  const area=page.getByRole('region',{name:'Customer amendments',exact:true});
  await button(area,'Refresh customer amendments').click();
  return area;
}

export async function createAmendmentDraft(page,fixture){
  const supplement=await makeReviewedSupplement(page,fixture,{both:true});
  const doc=await addSignedDocument(fixture);
  const area=await openAmendments(page),path='/v1/claims/'+fixture.claim.id+'/customer-amendments';
  await button(area,'Record externally signed base').click();
  await area.getByLabel('Contract reference',{exact:true}).fill('ROOF-BASE-41');
  await area.getByLabel('Converted job reference',{exact:true}).fill('SIGNED-JOB-705');
  await area.getByLabel('Customer signer',{exact:true}).fill('Alex Rivera');
  await area.getByLabel('Contract signing date',{exact:true}).fill('2025-11-01');
  await area.getByLabel('Original contract amount',{exact:true}).fill('18450.67');
  await area.getByRole('combobox',{name:'Signed evidence source',exact:true}).selectOption({label:'Job document'});
  await area.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(doc.document.id);
  await area.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(doc.version.id);
  const recorded=await savedCommand(page,path+'/base',()=>button(area,'Save signed base record').click());
  assert.equal(recorded.event.status,'recorded');
  assert.equal(await button(area,'Verify signed base').count(),0);
  let base;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const check=await openAmendments(reviewer);
    await button(check,'Review signed base').click();
    await check.getByLabel('Base review note').fill('Compared customer, original price and signature to page two of the supplied agreement.');
    base=(await savedCommand(reviewer,path+'/base',()=>button(check,'Verify signed base').click())).event;
  },'independent-base-reviewer');
  assert.equal(base.status,'verified');assert.notEqual(base.actor,recorded.event.actor);
  assert.equal(base.evidence.versionId,doc.version.id);assert.equal(base.evidence.sha256,doc.version.sha256);
  await button(area,'Refresh customer amendments').click();
  await button(area,'Draft customer amendment').click();
  const selected=area.getByRole('combobox',{name:'Supplement edition',exact:true});
  await selected.selectOption(supplement.saved.edition.id);
  const title='Requested ridge ventilation change';
  await area.getByLabel('Amendment title',{exact:true}).fill(title);
  await area.getByLabel('Amendment description',{exact:true}).fill('Prepare revised ventilation scope for customer consideration.');
  const draft=(await savedCommand(page,path,()=>button(area,'Save amendment draft').click())).event;
  assert.equal(draft.status,'draft');assert.equal(draft.financialEffect,'none');
  assert.equal(draft.base.sha256,base.sha256);assert.equal(draft.supplementEdition.sha256,supplement.saved.edition.sha256);
  return {supplement,doc,area,path,recorded:recorded.event,base,draft,title};
}
