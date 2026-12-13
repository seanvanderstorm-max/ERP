import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {uploadDocument} from '../../dist/src/documents/service.js';
import {receiptScanner} from '../../dist/tests/helpers/material-receipt-fixture.js';
import {cashDocumentActual} from '../../dist/tests/helpers/fixture-cash-actual.js';
import {act,base,choice,expectWeeks,read} from './cash-planning-driver.mjs';
import {onClose} from './cash-planning-close.mjs';
import {documentField} from './cash-planning-documents.mjs';
import {manual} from './cash-planning-factory.mjs';

export async function verify(harness){
  return onClose(harness,async(f,s)=>{
    const dated=await f.saveCash('add_manual_cash',manual('Next supplier balance','2026-01-14','outflow','20000'),s.outlay);
    const {actual}=await cashDocumentActual(f,dated,s.statement);
    const file=(await uploadDocument(f.db.pool,f.admin,{jobId:s.job.id,key:randomUUID(),filename:'customer-outstanding.csv',mediaType:'text/csv',
      bytes:Buffer.from('date,account,prior_due_cents,still_outstanding_cents\n2026-01-11,Customer receipt,60000,15000\n')},{scanner:receiptScanner})).result;
    return {actual,proofDoc:{jobId:s.job.id,documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}};
  },async({team,active,actual,proofDoc,statement})=>{
    const parent=(await read(team,base+'/'+active.planId)).plan,receipt=parent.lines.find(l=>l.label==='Customer receipt');
    const proof={actual:choice(actual.sha256),line:choice(receipt.id),remainingCents:'15000',followUpOn:'2026-01-16',statement:proofDoc,reason:'Confirmed $150 remains collectible.'};
    await act(team,'declare_roll_outstanding',{...proof,remainingCents:'60100'},{status:400,extra:documentField});
    const confirmed=await act(team,'declare_roll_outstanding',proof,{extra:documentField});
    assert.notEqual(confirmed.data.statement.sha256,statement.sha256);assert.deepEqual(confirmed.data.statement,proofDoc);
    const rolled=await act(team,'roll_forecast_week',{actual:choice(actual.sha256),title:'Next operating forecast',reason:'January 11 bank close is approved.'});
    assert.notEqual(rolled.planId,active.planId);assert.equal(rolled.result.openingCents,'117500');
    assert.equal(rolled.result.outstandingCarried[0].declaration.sha256,confirmed.sha256);
    assert.equal(rolled.result.unconfirmedElapsed.find(l=>l.label==='Supplier payment').amountCents,'40000');
    assert.equal(rolled.result.futureCarried[0].label,'Next supplier balance');
    const d=await expectWeeks(team,rolled.planId,'2026-01-12','117500',{1:['15000','20000']});
    assert.equal(d.plan.lines.length,2);assert.ok(d.plan.lines.every(l=>l.label!=='Supplier payment'));
    return 'rolled the plan from $1,175 actual closing cash, carried only $150 of a supported old receivable plus the $200 future bill, and kept the elapsed $400 payment out of the new forecast.';
  });
}
