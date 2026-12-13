import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {receiptReviewFixture} from './helpers/forecast-receipt-review.js';
test('P9HO split receipts identify one invoice edition and its current balance',async()=>{const db=await setupDatabase();try{const f=await receiptReviewFixture(db);try{
 const detail=await f.read(),split=(await f.get('/v1/cash-preparation/invoices/'+f.invoice.id+'/payer-split')).json();
 assert.deepEqual(detail.plan.lines.map((l:any)=>[l.payer,l.source.versionId]),[['carrier',split.invoice.versionId],['homeowner',split.invoice.versionId]]);
 assert.equal(split.totals.remainingCents,'42000');assert.equal(split.totals.carrierCents,'12000');
 }finally{await f.close();}}finally{await db.close();}});