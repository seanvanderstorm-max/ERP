import assert from 'node:assert/strict';
import {openPayerDispute,openInvoiceSource} from './collection-dispute-fixture.mjs';
import {recordPromise} from './collection-promise-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCollectionPromise(page,fixture){
  const invoice=await openPayerDispute(page,fixture);
  const carrier=await recordPromise(page,fixture,invoice.panel,{payer:'Synthetic carrier',by:'Morgan, carrier representative',amount:'95.00',kind:'written',reference:'Carrier correspondence C-49',linked:true});
  await carrier.article.getByText(/Carrier correspondence C-49/).first().waitFor();
  const owner=await recordPromise(page,fixture,invoice.panel,{payer:'Avery Customer',by:'Avery Customer',amount:'75.00',reference:'Telephone log H-37'});
  assert.equal(owner.event.data.dispute,null);assert.equal(carrier.event.data.dispute.disputeId,invoice.dispute.id);
  const current=await openInvoiceSource(page,fixture,invoice.panel,invoice.sourceId,invoice.invoiceRef);
  assert.equal(current.portionBalances[0].disputedCents,'17500');assert.equal(current.portionBalances[1].outstandingCents,'20000');
  await owner.article.getByText(/Telephone log H-37/).first().waitFor();
  await button(owner.article,'Void mistaken promise').click();
  await owner.article.getByLabel('Promise correction reason',{exact:true}).fill('The homeowner clarified the call was an estimate, not a promise.');
  await owner.article.getByLabel('Promise correction source',{exact:true}).fill('Telephone confirmation H-38');
  await savedCommand(page,owner.base+'/'+owner.id,()=>button(owner.article,'Confirm promise correction').click());
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===carrier.base+'/'+carrier.id),
    button(carrier.panel,'Open promise '+carrier.by).click()]);
  const {promise}=await r.json();assert.equal(promise.status,'active');assert.equal(promise.current.promisedCents,'9500');
  assert.equal(promise.original.sourceReference,'Carrier correspondence C-49');
  await carrier.article.getByText(/\$95\.00/).first().waitFor();
  console.log('P7JF signed-in Chromium captured a written carrier promise on a dispute and a separate homeowner telephone promise on an undisputed portion, then corrected only the homeowner record and preserved both invoice balances.');
}
