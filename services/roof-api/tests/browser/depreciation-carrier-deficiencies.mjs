import assert from 'node:assert/strict';
import {fileAcceptedPacket,chicagoToday} from './depreciation-filing-fixture.mjs';
import {recordDeficiency} from './depreciation-deficiency-fixture.mjs';
import {readReviewFile} from './depreciation-review-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCarrierDeficiencies(page,fixture){
  const file=await fileAcceptedPacket(page,fixture);
  const first=await recordDeficiency(page,file,{name:'Completion certificate date',wording:'Please confirm the completion date used on your certificate.'});
  const second=await recordDeficiency(page,file,{name:'Invoice signature',wording:'Supply the signed invoice face page.',amount:'0.00',due:chicagoToday()});
  assert.equal(first.event.data.amountCents,null);assert.equal(first.event.data.dueDate,null);
  assert.equal(second.event.data.amountCents,'0');assert.equal(second.event.data.dueDate,chicagoToday());
  assert.equal(first.event.data.filing.sha256,file.filing.sha256);assert.equal(second.event.data.filing.sha256,file.filing.sha256);
  await button(second.article,'Record carrier withdrawal').click();
  await second.article.getByLabel('Deficiency withdrawal date',{exact:true}).fill(chicagoToday());
  await second.article.getByLabel('Deficiency closure reason',{exact:true}).fill('Carrier accepted the existing invoice signature.');
  await second.article.getByRole('combobox',{name:'Withdrawal evidence source',exact:true}).selectOption('external_reference');
  await second.article.getByLabel('External evidence reference',{exact:true}).fill('Carrier clarification message no. 26');
  const {event:withdrawal}=await savedCommand(page,file.base,()=>button(second.article,'Confirm carrier withdrawal').click());
  const {report}=await readReviewFile(page,file.base,{refresh:true});
  assert.equal(report.deficiencies.openCount,1);assert.equal(report.deficiencies.withdrawnCount,1);
  const row=report.deficiencies.items.find(i=>i.deficiencyId===first.event.id);
  assert.equal(row.status,'open');assert.equal(row.amountCents,null);
  const other=report.deficiencies.items.find(i=>i.deficiencyId===second.event.id);
  assert.ok(JSON.stringify(other.closure).includes(withdrawal.sha256));
  assert.ok(!report.voidableFilingIds.includes(file.filing.data.filingId));
  assert.equal(await button(file.article,'Void filing receipt').count(),0);
  await second.article.getByText(/Carrier accepted the existing invoice signature/).waitFor();
  await first.article.getByText(/Please confirm the completion date/).waitFor();
  console.log('P7IY signed-in Chromium tracked two separate carrier requests from one notice, preserved unstated and zero amounts, and verified that withdrawing the invoice request left the certificate request and its filing open.');
}
