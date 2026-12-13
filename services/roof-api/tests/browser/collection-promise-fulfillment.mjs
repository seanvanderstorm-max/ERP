import assert from 'node:assert/strict';
import {verifiedDisputeInvoice} from './collection-dispute-fixture.mjs';
import {recordPromise} from './collection-promise-fixture.mjs';
import {verifiedExternalApplication} from './collection-application-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPromiseFulfillment(page,fixture){
  const invoice=await verifiedDisputeInvoice(page,fixture);
  const promise=await recordPromise(page,fixture,invoice.panel);
  const basis={invoice:invoice.invoiceRef,invoiceFace:'650.00',account:'Tarrant fixture books',payerRole:'homeowner',payerName:'Avery Customer'};
  const one=await verifiedExternalApplication(page,fixture,{...basis,ref:'HOME-APP-1',amount:'45.00',face:'45.00'});
  const two=await verifiedExternalApplication(page,fixture,{...basis,ref:'HOME-APP-2',amount:'30.00',face:'30.00'});
  const wrong=await verifiedExternalApplication(page,fixture,{...basis,ref:'CARRIER-APP-3',payerRole:'carrier',payerName:'Avery Customer',amount:'75.00',face:'75.00'});
  const panel=promise.article.getByRole('region',{name:'Promise fulfillment',exact:true}),path=promise.base+'/'+promise.id;
  async function link(source,amount){
    await panel.getByRole('combobox',{name:'Promise application source',exact:true}).selectOption('external');
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path+'/receipt-candidates'),
      button(panel,'Browse promise receipt applications').click()]);
    const candidates=(await r.json()).items;assert.ok(candidates.some(i=>i.source.sourceId===source.id));
    assert.equal(candidates.find(i=>i.source.sourceId===wrong.id),undefined);
    await panel.getByRole('combobox',{name:'Promise receipt application',exact:true}).selectOption(source.id);
    await panel.getByLabel('Promise match amount',{exact:true}).fill(amount);
    await panel.getByLabel('Promise match source',{exact:true}).fill('Collections match to '+source.ref);
    const {event}=await savedCommand(page,path,()=>button(panel,'Save promise receipt match').click());
    assert.equal(event.data.source.sourceId,source.id);
  }
  await link(one,'45.00');await panel.getByText(/Promise remaining \$30\.00/).waitFor();
  await link(two,'30.00');await panel.getByText(/Promise remaining \$0\.00/).waitFor();
  const second=panel.getByRole('article',{name:'Promise receipt match HOME-APP-2',exact:true});
  await button(second,'Void promise receipt match').click();
  await second.getByLabel('Promise match correction reason',{exact:true}).fill('Correct the application assigned to this promise.');
  await second.getByLabel('Promise match correction source',{exact:true}).fill('Controller reconciliation 31');
  await savedCommand(page,path,()=>button(second,'Confirm promise match correction').click());
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
    button(promise.panel,'Open promise '+promise.by).click()]);
  const {promise:item,fulfillment}=await r.json();assert.equal(item.status,'active');
  assert.equal(fulfillment.matchedCents,'4500');assert.equal(fulfillment.remainingCents,'3000');
  assert.equal(fulfillment.items.length,2);
  await panel.getByText(/Matched to promise \$45\.00/).waitFor();
  console.log('P7JH signed-in Chromium excluded the identically named carrier from a homeowner promise, fulfilled $75 with two verified invoice applications, and voided only the $30 match to restore its exact unpaid remainder.');
}
