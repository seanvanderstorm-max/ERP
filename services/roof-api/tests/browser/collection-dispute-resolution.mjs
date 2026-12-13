import assert from 'node:assert/strict';
import {openPayerDispute,openInvoiceSource} from './collection-dispute-fixture.mjs';
import {recordPromise} from './collection-promise-fixture.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDisputeResolution(page,fixture){
  const file=await openPayerDispute(page,fixture),path=file.base+'/'+file.dispute.id;
  const promise=await recordPromise(page,fixture,file.panel,{linked:true,payer:'Synthetic carrier',by:'Carrier representative',amount:'80.00'});
  const dispute=file.panel.getByRole('article',{name:'Payer dispute Synthetic carrier',exact:true});
  const review=dispute.getByRole('region',{name:'Dispute resolution',exact:true});
  async function resolve(amount,disposition,reference){
    await button(review,'Resolve disputed amount').click();
    await review.getByLabel('Resolved amount',{exact:true}).fill(amount);await review.getByLabel('Resolution date',{exact:true}).fill(chicagoToday());
    await review.getByRole('combobox',{name:'Resolution disposition',exact:true}).selectOption(disposition);
    await review.getByRole('textbox',{name:'Resolution reason',exact:true}).fill('Parties reviewed the disputed invoice portion and recorded their agreement.');
    await review.getByLabel('Resolution source',{exact:true}).fill(reference);
    await review.getByLabel('External evidence reference',{exact:true}).fill(reference+' signed memorandum');
    const {event}=await savedCommand(page,path,()=>button(review,'Save dispute resolution').click());return event;
  }
  const first=await resolve('75.00','company_concession','Office agreement 81');
  await review.getByText(/Still disputed \$100\.00/).first().waitFor();
  await resolve('100.00','payer_accepts_charges','Office agreement 82');
  await review.getByText(/Still disputed \$0\.00/).first().waitFor();
  const earlier=review.getByRole('article',{name:'Dispute resolution '+first.revision,exact:true});
  await button(earlier,'Reopen resolved amount').click();
  await earlier.getByLabel('Reopened amount',{exact:true}).fill('25.00');await earlier.getByLabel('Reopened date',{exact:true}).fill(chicagoToday());
  await earlier.getByRole('textbox',{name:'Reopening reason',exact:true}).fill('Corrected scope requires review of part of the first agreement.');
  await earlier.getByLabel('Reopening source',{exact:true}).fill('Collections review 83');
  await earlier.getByLabel('External evidence reference',{exact:true}).fill('Corrected scope attachment 83');
  const {event:reopen}=await savedCommand(page,path,()=>button(earlier,'Save dispute reopening').click());
  assert.equal(reopen.data.resolutionSha256,first.sha256);
  await review.getByText(/Still disputed \$25\.00/).first().waitFor();
  const invoice=await openInvoiceSource(page,fixture,file.panel,file.sourceId,file.invoiceRef);
  assert.deepEqual(invoice.portionBalances.map(r=>[r.outstandingCents,r.disputedCents]),[['40000','2500'],['20000','0']]);
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===promise.base+'/'+promise.id),
    button(promise.panel,'Open promise Carrier representative').click()]);
  const {promise:original}=await r.json();assert.equal(original.status,'active');assert.equal(original.current.promisedCents,'8000');
  console.log('P7JJ signed-in Chromium resolved a $175 dispute in two decisions and reopened $25 of the first one, while preserving the original $80 payer promise and both independently recorded invoice balances.');
}
