import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {receiptReviewFixture} from './helpers/forecast-receipt-review.js';
test('P9HQ freezes the forecast at the exact approved edition',async()=>{const db=await setupDatabase();try{const f=await receiptReviewFixture(db);try{
 const url='/v1/cash-forecasts/'+f.head.planId+'/job-backtests/'+f.native.job.id+'?revision='+f.head.revision+'&sha256=';
 const good=await f.get(url+f.head.sha256);assert.equal(good.statusCode,200,good.body);const w=good.json().weeks[0];assert.deepEqual([w.forecastCents,w.receiptCents,w.differenceCents,w.timing],['30000','12000','-18000','retrospective']);
 assert.equal((await f.get(url+'0'.repeat(64))).statusCode,409);
 }finally{await f.close();}}finally{await db.close();}});