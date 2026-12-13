import assert from 'node:assert/strict';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {createVerifiedCustomerSignature,openDecisions} from './amendment-signature-fixture.mjs';
import {openAmendments} from './customer-amendment-fixture.mjs';
import {inspectAmendment} from './amendment-review-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

async function loadInstruments(page,area,path){
  const instruments=area.getByRole('region',{name:'Later signed instruments',exact:true});
  const load=instruments.getByRole('button',{name:/^(Open|Refresh) signed instruments$/});
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),load.click()]);
  assert.equal(r.status(),200,await r.text());
  return {instruments,report:await r.json()};
}
export async function verifySignedInstruments(page,fixture){
  const state=await createVerifiedCustomerSignature(page,fixture),path=state.path+'/'+state.draft.amendmentId+'/signed-instruments';
  await inspectAmendment(page,state.area,state);
  const {instruments,report}=await loadInstruments(page,state.area,path);
  const original=report.originalAuthority;
  assert.equal(original.netChangeCents,'3500');assert.equal(original.evidence.sha256,state.signed.version.sha256);
  let previous=original;
  const day=state.receipt.presentedDate,events=[];
  for(const [type,net,source,note] of [
    ['replacement','4800','1500','Customer substitutes an expanded vent installation at a total forty-eight-dollar change.'],
    ['rescission','0','0','Customer rescinds the entire change and the forty-eight-dollar authorization.']
  ]){
    const doc=await sampleSignedFile(page,fixture,type,'Synthetic '+type+' signed by Alex Rivera on '+day+'. '+note);
    await button(instruments,'Record later signed instrument').click();
    await instruments.getByRole('combobox',{name:'Signed instrument type',exact:true}).selectOption(type);
    await instruments.getByLabel('Later instrument signer',{exact:true}).fill('Alex Rivera');
    await instruments.getByLabel('Later signing date',{exact:true}).fill(day);
    await instruments.getByLabel('Instrument effective date',{exact:true}).fill(day);
    await instruments.getByLabel('Instrument reason',{exact:true}).fill(note);
    if(type==='replacement'){
      await instruments.getByLabel('Replacement net change',{exact:true}).fill('48.00');
      await instruments.getByLabel('Replacement source allocation RF',{exact:true}).fill('15.00');
    }
    await instruments.getByRole('combobox',{name:'Later signed evidence source',exact:true}).selectOption('job_document');
    await instruments.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(doc.document.id);
    await instruments.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(doc.version.id);
    const {event:record}=await savedCommand(page,path,()=>button(instruments,'Save signed instrument').click());
    assert.equal(record.status,'recorded');
    const pending=await loadInstruments(page,state.area,path);
    assert.equal(pending.report.effectiveAuthority.sha256,previous.sha256);
    assert.equal(await button(instruments,'Review signed instrument').count(),0);
    let verified;
    await withClaimReviewer(page,fixture,async reviewer=>{
      const area=await openAmendments(reviewer);await inspectAmendment(reviewer,area,state);
      const {instruments:review}=await loadInstruments(reviewer,area,path);
      await button(review,'Review signed instrument').click();
      await review.getByLabel('Instrument review note',{exact:true}).fill('Verified '+type+' against the signed customer document and prior authority.');
      verified=(await savedCommand(reviewer,path,()=>button(review,'Verify signed instrument').click())).event;
    },'independent-'+type+'-reviewer');
    assert.equal(verified.status,'verified');assert.notEqual(verified.actor,record.actor);
    const updated=await loadInstruments(page,state.area,path),authority=updated.report.effectiveAuthority;
    assert.equal(authority.kind,type);assert.equal(authority.netChangeCents,net);assert.equal(authority.evidence.sha256,doc.version.sha256);
    assert.equal(updated.report.originalAuthority.sha256,original.sha256);
    if(type==='replacement')assert.equal(authority.sourceAllocations.find(a=>a.code==='RF').amountCents,source);
    else assert.deepEqual(authority.sourceAllocations,[]);
    const effective=instruments.getByRole('region',{name:'Authority effective today',exact:true});
    await effective.getByText(doc.version.sha256,{exact:false}).waitFor();
    const originalView=instruments.getByRole('region',{name:'Original signed authority',exact:true});
    await originalView.getByText(state.signed.version.sha256,{exact:false}).waitFor();
    events.push({verified,doc});previous=authority;
  }
  for(const {verified,doc} of events){
    const article=instruments.getByRole('article',{name:'Signed instrument revision '+verified.revision,exact:true});
    await article.getByText(doc.version.sha256,{exact:false}).waitFor();
  }
  const decisions=await openDecisions(state.area);
  await decisions.getByText(state.edition.contentSha256,{exact:false}).first().waitFor();
  console.log('P7ID signed-in Chromium followed a $35 signed change through an independently verified $48 replacement and a later signed rescission to zero, preserved each document and the original signature, and kept each previous authorization effective until a different staff member verified the next instrument.');
}
