import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {billingCommand} from '../../dist/src/billing/service.js';
import {forecastInvoice} from '../../dist/tests/helpers/fixture-cash-invoice.js';
import {uploadDocument} from '../../dist/src/documents/service.js';
import {receiptScanner} from '../../dist/tests/helpers/material-receipt-fixture.js';
import {act,base,read} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {payroll} from './cash-planning-payroll.mjs';

export async function verify(harness){
  return onPlan(harness,async(f,open)=>{
    const s=await forecastInvoice(f.db,'2026-01-06'),source=(await f.get(base+'/sources?kind=invoice&jobId='+s.jobId)).json().items[0];
    let h=await f.saveCash('plan_invoice_receipt',{invoice:source.pin,date:'2026-01-08',confidence:'expected'},open);
    const file=await uploadDocument(f.db.pool,f.admin,{jobId:s.jobId,key:randomUUID(),filename:'crew-evidence.csv',mediaType:'text/csv',bytes:Buffer.from('crew,pay\nSynthetic,4500\n')},{scanner:receiptScanner});
    const original={jobId:s.jobId,documentId:file.result.document.id,versionId:file.result.version.id,sha256:file.result.version.sha256};
    h=await f.saveCash('schedule_payroll',payroll(original),h);
    return {s,source,original};
  },async({f,team,opening,scenario:{s,source,original}})=>{
    const data={asOfOn:'2026-01-20',staleDays:14,reason:'Compare dated working inputs to current supporting records.'};
    const initial=await act(team,'review_forecast_exceptions',data);
    assert.equal(initial.result.affectedCount,2);assert.ok(initial.result.rows.every(r=>r.issues.every(i=>i.code==='past_due')));
    await billingCommand(f.db.pool,s.f.writer,'revise',{reason:'Authorized invoice amendment.'},randomUUID(),s.invoice.id,3);
    await billingCommand(f.db.pool,s.f.writer,'update',{data:s.f.invoiceData(s.basis,'INV-BILLING-1','60000','4800')},randomUUID(),s.invoice.id,4);
    await s.f.acceptBilling(s.invoice.id,5,'revised-for-exception');
    const updated=(await uploadDocument(f.db.pool,f.admin,{jobId:s.jobId,key:randomUUID(),documentId:original.documentId,expectedRevision:1,
      filename:'revised-crew-evidence.csv',mediaType:'text/csv',bytes:Buffer.from('crew,pay\nSynthetic,4550\n')},{scanner:receiptScanner})).result;
    const second=await act(team,'review_forecast_exceptions',data);
    const invoice=second.result.rows.find(r=>r.issues.some(i=>i.code==='source_changed')),doc=second.result.rows.find(r=>r.issues.some(i=>i.code==='statement_changed'));
    assert.deepEqual(invoice.issues.find(i=>i.code==='source_changed').original,source.pin);
    assert.equal(doc.issues.find(i=>i.code==='statement_changed').current.versionId,updated.version.id);
    const report=team.page.getByRole('region',{name:'Cash exceptions'});
    await report.getByLabel('Find an exception').fill('Payroll TX-01');await report.locator('summary').click();
    assert.ok((await report.innerText()).includes(original.sha256));
    await report.getByLabel('Saved aging review').selectOption(initial.sha256);
    assert.equal((await read(team,base+'/'+opening.planId)).plan.lines.find(l=>l.sourceKind==='invoice').amountCents,'54000');
    return 'found an amended $540 invoice and a revised crew payroll statement, displayed both editions as exceptions, and reopened the earlier dated review with the original planned cash intact.';
  });
}
