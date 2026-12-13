import assert from 'node:assert/strict';
import {verifiedDisputeInvoice,navigateToCollectionJob,disputePanel} from './collection-dispute-fixture.mjs';
import {afterToday,recordPromise,promisePanel} from './collection-promise-fixture.mjs';
import {verifiedExternalApplication} from './collection-application-fixture.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPromiseAsOf(page,fixture){
  const invoiceDate=afterToday(-12),date=afterToday(-6),due=afterToday(-3),today=chicagoToday();
  const invoice=await verifiedDisputeInvoice(page,fixture,{invoiceDate,balanceDate:invoiceDate});
  const p=await recordPromise(page,fixture,invoice.panel,{amount:'75.00',date,due});
  const source=await verifiedExternalApplication(page,fixture,{ref:'HOME-DATED-8',invoice:invoice.invoiceRef,invoiceDate,invoiceFace:'650.00',
    account:'Tarrant fixture books',amount:'75.00',face:'75.00',payerRole:'homeowner',payerName:'Avery Customer'});
  const past=p.article.getByRole('region',{name:'Promise status by date',exact:true}),path=p.base+'/'+p.id;
  async function lookup(day,basis){
    await past.getByLabel('As-of date',{exact:true}).fill(day);
    await past.getByRole('combobox',{name:'Promise date basis',exact:true}).selectOption(basis);
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path+'/as-of'),
      button(past,'Check promise status').click()]);assert.equal(r.status(),200,await r.text());return r.json();
  }
  assert.equal((await lookup(due,'source_dates')).report.status,'due_today');
  const aged=await lookup(afterToday(-1),'source_dates');assert.equal(aged.report.status,'overdue');assert.equal(aged.report.overdueDays,2);
  const unknown=await lookup(afterToday(-1),'recorded_by_day');assert.equal(unknown.report.status,'not_yet_recorded');
  const original=await lookup(today,'source_dates');assert.equal(original.report.remainingCents,'7500');assert.equal(original.report.overdueDays,3);
  const second=await page.context().newPage();
  try{
    await second.goto(page.url());await navigateToCollectionJob(second);await button(disputePanel(second),'Open collection disputes').click();
    const register=promisePanel(second);await button(register,'Open payment promises').click();await button(register,'Open promise Avery Customer').click();
    const fulfill=register.getByRole('region',{name:'Promise fulfillment',exact:true});
    await button(fulfill,'Browse promise receipt applications').click();
    await fulfill.getByRole('combobox',{name:'Promise receipt application',exact:true}).selectOption(source.id);
    await fulfill.getByLabel('Promise match amount',{exact:true}).fill('75.00');
    await fulfill.getByLabel('Promise match source',{exact:true}).fill('Customer receipt settled on the observed application date.');
    await savedCommand(second,path,()=>button(fulfill,'Save promise receipt match').click());
    await fulfill.getByText(/Promise remaining \$0\.00/).waitFor();
  }finally{await second.close();}
  const [replay]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path+'/as-of'),
    button(past,'Recheck same history').click()]);
  const replayed=await replay.json();assert.equal(replayed.report.sha256,original.report.sha256);assert.equal(replayed.report.remainingCents,'7500');
  const final=await lookup(today,'source_dates');assert.equal(final.report.status,'fulfilled');assert.equal(final.report.remainingCents,'0');
  assert.notEqual(final.report.sha256,original.report.sha256);
  const yesterday=await lookup(afterToday(-1),'source_dates');assert.equal(yesterday.report.remainingCents,'7500');assert.equal(yesterday.report.overdueDays,2);
  const jobView=p.panel.getByRole('region',{name:'Job promises by date',exact:true});
  await jobView.getByLabel('Job promise as-of date',{exact:true}).fill(afterToday(-1));
  await jobView.getByRole('combobox',{name:'Promise status filter',exact:true}).selectOption('overdue');
  await button(jobView,'Find promises by date').click();
  await button(jobView,'Open dated promise Avery Customer').click();
  const result=p.article.getByRole('region',{name:'As-of promise result',exact:true});
  await result.getByRole('heading',{name:'Overdue',exact:true}).waitFor();
  assert.ok((await result.innerText()).includes(afterToday(-1)));
  console.log('P7JI signed-in Chromium distinguished due-day, overdue and unknown-as-recorded dates, reproduced a $75 unpaid snapshot after a later payment, and verified that current fulfillment left the earlier overdue balance intact.');
}
