import assert from 'node:assert/strict';
import {createEndorsementRequirements,endorsementCard} from './mortgage-endorsement-fixture.mjs';
import {readMortgageCase} from './mortgage-case-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyEndorsementEvidence(page,fixture){
  const s=await createEndorsementRequirements(page,fixture),[owner,trustee]=s.payees;
  const date=fixture.claim.data.lossDate,doc=await sampleSignedFile(page,fixture,'endorsement','Synthetic endorsed check. Avery West, acting for Jordan Lee as owner representative on '+date+'.');
  async function start(payee,signer){
    const article=endorsementCard(s.endorsements,payee);
    await button(article,'Record endorsement').click();
    await article.getByLabel('Endorsement signer',{exact:true}).fill(signer);
    await article.getByLabel('Endorsement date',{exact:true}).fill(date);return article;
  }
  const a=await start(owner,'Avery West');
  await a.getByLabel('Signer capacity',{exact:true}).fill('Authorized owner representative');
  await a.getByRole('combobox',{name:'Endorsement evidence source',exact:true}).selectOption('job_document');
  await a.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(doc.document.id);
  await a.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(doc.version.id);
  const {event:first}=await savedCommand(page,s.base,()=>button(a,'Save endorsement evidence').click());
  assert.equal(first.data.payeeId,owner.id);assert.equal(first.data.evidence.sha256,doc.version.sha256);
  assert.equal(first.data.requirementSha256,owner.event.sha256);
  await s.endorsements.getByText('1 outstanding endorsement',{exact:true}).waitFor();
  await endorsementCard(s.endorsements,trustee).getByText(/^Outstanding · Lender instruction/).waitFor();
  const b=await start(trustee,'Jordan Lee');
  await b.getByRole('combobox',{name:'Endorsement evidence source',exact:true}).selectOption('external_reference');
  await b.getByLabel('External evidence reference',{exact:true}).fill('Lender physical endorsement register F-105');
  const {event:second}=await savedCommand(page,s.base,()=>button(b,'Save endorsement evidence').click());
  assert.equal(second.data.payeeId,trustee.id);assert.equal(second.data.evidence.sha256,null);
  await s.endorsements.getByText('0 outstanding endorsements',{exact:true}).waitFor();
  await button(a,'Retract endorsement').click();
  await a.getByLabel('Retraction reason',{exact:true}).fill('Lender corrected its earlier assessment of owner agency.');
  await a.getByLabel('Retraction source reference',{exact:true}).fill('Lender correction F-109');
  const {event:retracted}=await savedCommand(page,s.base,()=>button(a,'Save endorsement retraction').click());
  assert.equal(retracted.data.payeeId,owner.id);
  await s.endorsements.getByText('1 outstanding endorsement',{exact:true}).waitFor();
  const {report}=await readMortgageCase(page,s.checks,s.base);
  const active=report.endorsements.items.find(i=>i.payeeId===owner.id),complete=report.endorsements.items.find(i=>i.payeeId===trustee.id);
  assert.equal(active.status,'outstanding');assert.ok(active.lastRetraction);
  assert.equal(complete.status,'endorsed');assert.equal(complete.endorsement.event.sha256,second.sha256);
  assert.equal(report.currentCheck.sha256,s.current.sha256);
  await button(s.area,'View mortgage case history').click();
  await s.area.getByText(first.sha256,{exact:true}).waitFor();
  await s.area.getByText(retracted.sha256,{exact:true}).waitFor();
  console.log('P7II signed-in Chromium recorded a dated representative endorsement against the owner’s exact requirement and PDF version, kept the identically named trustee open until lender evidence arrived, and retracted only the owner endorsement while retaining both original events.');
}
