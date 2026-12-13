import assert from 'node:assert/strict';
import {verifiedDisputeInvoice} from './collection-dispute-fixture.mjs';
import {afterToday,recordPromise} from './collection-promise-fixture.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPromiseRevision(page,fixture){
  const invoice=await verifiedDisputeInvoice(page,fixture);
  const original=await recordPromise(page,fixture,invoice.panel,{by:'Avery Customer',due:afterToday(2)});
  const sibling=await recordPromise(page,fixture,invoice.panel,{by:'Household representative',amount:'100.00',due:afterToday(4),reference:'Joint household note 2'});
  const {panel,base,id,article}=original,path=base+'/'+id;
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),button(panel,'Open promise Avery Customer').click()]);
  const {revisionCapacity}=await r.json();assert.equal(revisionCapacity.maximumCents,'10000');
  async function revise(amount,date,reference,reason){
    await button(article,'Revise payment promise').click();
    await article.getByLabel('Revised promise amount',{exact:true}).fill(amount);
    await article.getByLabel('Renegotiation date',{exact:true}).fill(chicagoToday());
    await article.getByLabel('Revised expected payment date',{exact:true}).fill(date);
    await article.getByRole('combobox',{name:'Revised promise source type',exact:true}).selectOption('written');
    await article.getByLabel('Revised promise source reference',{exact:true}).fill(reference);
    await article.getByRole('textbox',{name:'Renegotiation reason',exact:true}).fill(reason);
    const {event}=await savedCommand(page,path,()=>button(article,'Save revised promise').click());return event;
  }
  const change=await revise('95.00',afterToday(6),'Signed note A-2','Homeowner increased the promised payment after reviewing the invoice.');
  assert.equal(change.data.prior.sha256,original.event.sha256);
  const dateOnly=await revise('95.00',afterToday(9),'Signed note A-3','Payroll date moved by three business days.');
  assert.equal(dateOnly.data.prior.sha256,change.sha256);
  const current=article.getByRole('region',{name:'Current promise',exact:true}),initial=article.getByRole('region',{name:'Original promise',exact:true});
  await current.getByText(/\$95\.00/).first().waitFor();await initial.getByText(/\$75\.00/).first().waitFor();
  const audit=article.locator('details').filter({hasText:'Promise revision history'});await audit.locator('summary').click();
  const details=await audit.innerText();for(const text of ['Signed note A-2','Signed note A-3','Payroll date moved'])assert.ok(details.includes(text),text);
  const [other]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===base+'/'+sibling.id),
    button(panel,'Open promise Household representative').click()]);
  const {promise}=await other.json();assert.equal(promise.current.promisedCents,'10000');assert.equal(promise.current.event.sha256,sibling.event.sha256);
  console.log('P7JG signed-in Chromium revised one homeowner promise from $75 to $95, revised just its due date a second time, and verified both written sources and the unchanged $100 promise on the same payer portion.');
}
