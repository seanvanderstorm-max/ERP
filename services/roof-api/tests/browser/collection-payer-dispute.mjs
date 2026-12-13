import assert from 'node:assert/strict';
import {openInvoiceSource,openPayerDispute} from './collection-dispute-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPayerDispute(page,fixture){
  const f=await openPayerDispute(page,fixture),id=f.dispute.disputeId??f.dispute.id;
  const current=await openInvoiceSource(page,fixture,f.panel,f.sourceId,f.invoiceRef);
  const lookup=item=>item.portionBalances.map(p=>[p.payerRole,p.outstandingCents,p.disputedCents,p.availableCents]);
  assert.deepEqual(lookup(current),[['carrier','40000','17500','22500'],['homeowner','20000','0','20000']]);
  const balance=f.panel.getByRole('region',{name:'Invoice balance '+f.invoiceRef,exact:true});
  await balance.getByText(/Available to dispute \$225\.00/).waitFor();
  await balance.getByText(/Available to dispute \$200\.00/).waitFor();
  await button(f.panel,'Open dispute Synthetic carrier').click();
  await button(f.panel,'Void mistaken dispute').click();
  await f.panel.getByLabel('Dispute correction reason',{exact:true}).fill('Accounting confirmed the carrier never challenged this amount.');
  await f.panel.getByLabel('Dispute correction source',{exact:true}).fill('Office correction DIS-2');
  await savedCommand(page,f.base+'/'+id,()=>button(f.panel,'Confirm dispute correction').click());
  const restored=await openInvoiceSource(page,fixture,f.panel,f.sourceId,f.invoiceRef);
  assert.deepEqual(lookup(restored),[['carrier','40000','0','40000'],['homeowner','20000','0','20000']]);
  console.log('P7JD signed-in Chromium opened a first job without an insurance claim, independently verified its two invoice payer portions, disputed $175 only against the carrier and restored it on correction while the homeowner balance remained $200.');
}
