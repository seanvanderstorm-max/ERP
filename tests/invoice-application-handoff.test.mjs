import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {acceptedInvoiceSelection,invoiceApplicationStatus,invoiceApplicationDraft} from '../src/lib/invoice-application-handoff.mjs';

const selection={invoiceId:randomUUID(),invoiceVersionId:randomUUID(),customerId:randomUUID()};
const record={id:selection.invoiceId,kind:'invoice',state:'accepted',effectiveRevision:3,revision:7,packet:{customer:{id:selection.customerId}}};
const versions=[{id:selection.invoiceVersionId,number:3,action:'accept'},{id:randomUUID(),number:7,action:'discard'}];
const sources={billing:[{kind:'invoice',id:selection.invoiceId,version_id:selection.invoiceVersionId,customer_id:selection.customerId}]};
const balance={id:selection.invoiceId,versionId:selection.invoiceVersionId,customerId:selection.customerId,sourceStatus:'current_version_posted',remainingPreparationCents:'4500'};

test('an accepted invoice handoff uses the effective approval and leaves amounts and funding undecided',()=>{
  assert.deepEqual(acceptedInvoiceSelection(record,versions),selection);
  assert.deepEqual(invoiceApplicationDraft(selection,sources,{invoices:[balance]}),{
    customerId:selection.customerId,allocations:[{invoiceId:selection.invoiceId,invoiceVersionId:selection.invoiceVersionId,amountCents:'0'}]
  });
  assert.equal(acceptedInvoiceSelection({...record,state:'draft'},versions),null);
  assert.equal(acceptedInvoiceSelection({...record,kind:'credit'},versions),null);
  assert.equal(acceptedInvoiceSelection(record,versions.slice(1)),null);
});

test('payment preparation requires an active matching posting and available capacity on both reads',()=>{
  for (const change of [
    {sourceStatus:'posting_not_current'}, {sourceStatus:'pending_correction'}, {versionId:randomUUID()},
    {customerId:randomUUID()}, {remainingPreparationCents:'0'}, {remainingPreparationCents:0}, {remainingPreparationCents:'-1'}
  ]) {
    const report={invoices:[{...balance,...change}]};
    assert.notEqual(invoiceApplicationStatus(selection,report),'eligible');
    assert.equal(invoiceApplicationDraft(selection,sources,report),null);
  }
  for(const change of [{kind:'credit'},{version_id:randomUUID()},{customer_id:randomUUID()}]) {
    assert.equal(invoiceApplicationDraft(selection,{billing:[{...sources.billing[0],...change}]},{invoices:[balance]}),null);
  }
});
