import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {payerBalanceFixture} from './helpers/named-invoice-payers.js';
import {invoicePayerSplit} from '../src/cash/payer-split.js';
import {reviewPayerResponsibility} from '../src/cash/review-payer-responsibility.js';
test('P9GK accepted carrier receipt is counted exactly once even when included in the reviewed statement',async()=>{
 const db=await setupDatabase();try{
 const f=await payerBalanceFixture(db),report=await invoicePayerSplit(db.pool,f.writer,f.invoice.id,{version:f.source.invoiceVersionId,source:f.statement.id});
 assert.deepEqual(report.reviewedPayers!.payers.map(p=>p.remainingCents),['21000','10000']);
 assert.equal(report.reviewedPayers!.payers[0]!.applications[0]!.applicationReference,f.applicationReference);
 const unclear=reviewPayerResponsibility({record:{balanceAsOf:'2020-01-01',portions:[{assignedCents:'100',outstandingCents:'75',payerName:'A',payerRole:'carrier'}]}},[]);assert.equal(unclear.payers[0]!.remainingCents,null);
 }finally{await db.close();}
});