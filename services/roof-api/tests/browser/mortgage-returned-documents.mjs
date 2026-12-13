import assert from 'node:assert/strict';
import {createLenderPacket} from './mortgage-packet-fixture.mjs';
import {documentCard} from './mortgage-document-fixture.mjs';
import {readMortgageCase} from './mortgage-case-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyReturnedDocuments(page,fixture){
  const s=await createLenderPacket(page,fixture),day=fixture.claim.data.lossDate;
  async function issue(item,kind,reason,source){
    const article=documentCard(s,item.name);
    await button(article,'Record lender document issue').click();
    await article.getByRole('combobox',{name:'Lender issue type',exact:true}).selectOption(kind);
    await article.getByRole('combobox',{name:'Packet cited by lender',exact:true}).selectOption(s.packet.id);
    await article.getByLabel('Lender issue date',{exact:true}).fill(day);
    await article.getByLabel('Lender issue reason',{exact:true}).fill(reason);
    await article.getByLabel('Lender notice source',{exact:true}).fill(source);
    const {event}=await savedCommand(page,s.base,()=>button(article,'Save lender document issue').click());
    assert.equal(event.data.itemId,item.id);
    await article.getByText('Needs correction',{exact:true}).waitFor();
    return event;
  }
  const rejected=await issue(s.invoice,'rejected','Lender asked for the unit cost on page two.','Lender rejection 71');
  const missing=await issue(s.inspection,'missing','Field inspection was absent from the delivered packet.','Lender omission notice 74');
  await documentCard(s,s.waiver.name).getByText('Completed',{exact:true}).waitFor();
  const replacement=await sampleSignedFile(page,fixture,'corrected-invoice','Synthetic revised contractor invoice with a unit cost on page two.',s.doc);
  const a=documentCard(s,s.invoice.name);
  await button(a,'Correct lender document').click();
  await a.getByLabel('Document correction date',{exact:true}).fill(day);
  await a.getByLabel('Document correction reason',{exact:true}).fill('Provided the lender the requested unit cost detail for review.');
  await a.getByRole('combobox',{name:'Corrected document evidence source',exact:true}).selectOption('job_document');
  await a.getByRole('combobox',{name:'Lender job document',exact:true}).selectOption(replacement.document.id);
  await a.getByRole('combobox',{name:'Lender document version',exact:true}).selectOption(replacement.version.id);
  const {event:correction}=await savedCommand(page,s.base,()=>button(a,'Save corrected document').click());
  const {report}=await readMortgageCase(page,s.checks,s.base),items=report.documentChecklist.items;
  const invoice=items.find(i=>i.itemId===s.invoice.id),inspection=items.find(i=>i.itemId===s.inspection.id);
  assert.equal(invoice.status,'completed');assert.equal(invoice.completion.evidence.sha256,replacement.version.sha256);
  const oldIssue=invoice.issues.find(i=>i.notice.sha256===rejected.sha256);
  assert.equal(oldIssue.status,'corrected');assert.equal(oldIssue.originalCompletion.evidence.sha256,s.doc.version.sha256);
  assert.equal(inspection.status,'needs_correction');assert.equal(inspection.issues[0].notice.sha256,missing.sha256);
  assert.equal(report.packets.items.length,1);assert.equal(report.packets.items[0].documents.find(d=>d.itemId===s.invoice.id).evidence.sha256,s.doc.version.sha256);
  await s.packets.getByRole('checkbox',{name:'Include '+s.invoice.name+' in lender packet',exact:true}).check();
  await s.packets.getByLabel('Lender packet recipient',{exact:true}).fill('Synthetic lender desk');
  await s.packets.getByRole('combobox',{name:'Lender delivery channel',exact:true}).selectOption('lender_portal');
  await s.packets.getByLabel('Lender delivery date',{exact:true}).fill(day);
  await s.packets.getByLabel('Lender delivery reference',{exact:true}).fill('CORRECTION-PACKET-81');
  const {event:sent}=await savedCommand(page,s.base,()=>button(s.packets,'Record lender packet delivery').click());
  assert.equal(sent.data.documents.length,1);assert.equal(sent.data.documents[0].completion.sha256,correction.sha256);
  assert.equal(sent.data.documents[0].evidence.sha256,replacement.version.sha256);
  const delivery=s.packets.getByRole('article',{name:'Lender packet CORRECTION-PACKET-81',exact:true});
  await delivery.locator('summary').filter({hasText:'Delivered document source'}).click();
  await delivery.getByText(replacement.version.sha256,{exact:true}).waitFor();
  console.log('P7IL signed-in Chromium distinguished a rejected invoice from an omitted inspection, corrected only the rejected document, and confirmed that the original lender packet kept its original file while a separately recorded delivery contained the corrected version.');
}
