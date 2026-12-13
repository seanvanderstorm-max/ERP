import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {receiptReviewFixture} from './helpers/forecast-receipt-review.js';
import {receiptVariance} from '../src/cash-forecasts/receipt-variance.js';
test('P9HR weekly timing and amount components reconcile independently',async()=>{const db=await setupDatabase();try{const f=await receiptReviewFixture(db);try{
 const r=await f.get('/v1/cash-forecasts/'+f.head.planId+'/job-backtests/'+f.native.job.id+'?revision='+f.head.revision+'&sha256='+f.head.sha256);
 assert.equal(r.statusCode,200,r.body);assert.equal(r.json().weeks[0].effects.amountCents,'-18000');
 const p={id:'line',invoiceVersionId:'v',invoiceId:'i',payer:'carrier',date:'2026-01-06',amountCents:'100'},a={...p,date:'2026-01-12',applicationId:'a',amountCents:'75'};
 const w=receiptVariance({week:1,startOn:'2026-01-05',endOn:'2026-01-11'},'2026-01-05',[p],[a]);assert.deepEqual([w.timingCents,w.amountCents],['-75','-25']);
 }finally{await f.close();}}finally{await db.close();}});