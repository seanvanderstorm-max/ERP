import assert from 'node:assert/strict';
import {makeReconciledBilling,recordBillingLine,reviewBillingLines} from './wip-billing-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyBillingReconciliation(page,fixture){
  const billing=await makeReconciledBilling(page,fixture),{area,path,event}=billing;
  const t=event.totals;
  assert.deepEqual([t.invoiceGrossCents,t.creditGrossCents,t.reversalGrossCents,t.grossBilledCents,t.retainedIncludedCents,t.taxCents,t.netDueBeforePaymentsCents],
    ['3800000','-200000','-100000','3500000','350000','0','3150000']);
  const reversal=event.items.map(group=>group.source).find(line=>line.kind==='reversal');
  assert.equal(reversal.reverses.sourceId,billing.invoice.event.sourceId);
  assert.equal(reversal.reverses.sha256,billing.invoiceReview.sha256);
  const later=await recordBillingLine(page,billing,{kind:'invoice',ref:'INV-12',gross:'1200.00',hold:'120.00'});
  await reviewBillingLines(page,fixture,billing,[later],'billing-additional-line-controller');
  const updated=await readOnClick(page,path,button(area,'Refresh billing reconciliation'));
  assert.equal(updated.preview.totals.grossBilledCents,'3620000');
  await area.getByLabel('Billing reconciliation edition',{exact:true}).fill(String(event.revision));
  const old=await readOnClick(page,path+'/revisions/'+event.revision,button(area,'Open historical billings'));
  assert.equal(old.event.sha256,event.sha256);assert.equal(old.event.totals.grossBilledCents,'3500000');
  const historical=area.getByRole('region',{name:'Historical billing reconciliation',exact:true});
  for(const [source,review] of [[billing.invoice,billing.invoiceReview],[billing.credit,billing.creditReview],[billing.reversal,billing.reversalReview]]){
    const detail=await readOnClick(page,billing.sourcePath+'/'+source.event.sourceId+'/revisions/'+review.revision,
      button(historical,'Open billed line '+source.ref+' · '+source.line));
    assert.equal(detail.event.sha256,review.sha256);
    await historical.getByText(source.proof,{exact:true}).first().waitFor();
  }
  console.log('P7KK signed-in Chromium traced $35,000 gross billings to a $38,000 invoice, a $2,000 credit and a $1,000 partial reversal. The $3,500 retained remained within gross, leaving $31,500 due. Each source edition reopened after a later invoice changed the current ledger.');
}
