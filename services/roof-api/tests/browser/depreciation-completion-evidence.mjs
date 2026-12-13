import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openEvidenceChecklist,addEvidenceRequirement,saveCompletionEvidence} from './depreciation-evidence-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCompletionEvidence(page,fixture){
  const file=await openEvidenceChecklist(page,fixture);
  const invoice=await addEvidenceRequirement(page,file,'Completion invoice','Carrier request line 1','Collections desk');
  const photos=await addEvidenceRequirement(page,file,'Field photographs','Carrier request line 2','Field supervisor');
  const retained=await sampleSignedFile(page,fixture,'depreciation-invoice','Original completion invoice for the synthetic claim.');
  const event=await saveCompletionEvidence(page,fixture,file,invoice,{doc:retained,note:'Final invoice submitted by crew office.'});
  assert.equal(event.data.evidence.versionId,retained.version.id);
  await photos.card.getByText(/^Outstanding · Carrier request line 2/).waitFor();
  await sampleSignedFile(page,fixture,'depreciation-invoice','Later invoice revision, independent of the completed item.',retained);
  const [fileDownload]=await Promise.all([page.waitForEvent('download'),button(invoice.card,'Download completion evidence').click()]);
  const hash=createHash('sha256');for await(const chunk of await fileDownload.createReadStream())hash.update(chunk);
  assert.equal(hash.digest('hex'),retained.version.sha256);
  await button(invoice.card,'Retract completion evidence').click();
  await invoice.card.getByLabel('Evidence correction reason',{exact:true}).fill('Crew confirmed the invoice was preliminary.');
  await invoice.card.getByLabel('Evidence correction source',{exact:true}).fill('Crew correction note 15');
  await savedCommand(page,file.base,()=>button(invoice.card,'Confirm evidence retraction').click());
  await invoice.card.getByText(/^Outstanding · Carrier request line 1/).waitFor();
  await button(photos.card,'Withdraw evidence requirement').click();
  await photos.card.getByLabel('Evidence correction reason',{exact:true}).fill('Carrier expressly waived photographs.');
  await photos.card.getByLabel('Evidence correction source',{exact:true}).fill('Waiver notice 16');
  await savedCommand(page,file.base,()=>button(photos.card,'Confirm requirement withdrawal').click());
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===file.base),
    button(file.area,'Refresh depreciation collection file').click()]);
  const {completionChecklist:state}=await response.json();
  assert.equal(state.outstandingCount,1);assert.equal(state.withdrawnCount,1);assert.equal(state.completedCount,0);
  const original=state.items.find(i=>i.itemId===invoice.event.id);
  assert.ok(JSON.stringify(original.completionHistory).includes(retained.version.sha256));
  await photos.card.getByText(/^Withdrawn · Carrier request line 2/).waitFor();
  console.log('P7IU signed-in Chromium completed one of two evidence requirements, downloaded its original PDF after a newer upload, reopened just that requirement and retained the carrier waiver for the other.');
}
