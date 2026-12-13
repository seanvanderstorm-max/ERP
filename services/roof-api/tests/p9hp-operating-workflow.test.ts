import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {receiptReviewFixture} from './helpers/forecast-receipt-review.js';
test('P9HP one accepted receipt only reduces the matching forecast payer once',async()=>{const db=await setupDatabase();try{const f=await receiptReviewFixture(db);try{
 const lines=(await f.read()).plan.lines;const r=(await f.get('/v1/cash-forecasts/'+f.head.planId+'/receipts/'+lines[0].id)).json();
 assert.deepEqual(r.settlement.rows.map((l:any)=>[l.payer,l.matchedCents,l.remainingCents]),[['carrier','12000','18000'],['homeowner','0','24000']]);
 assert.equal(r.settlement.matches.length,1);assert.equal(r.settlement.unresolvedCents,'0');
 }finally{await f.close();}}finally{await db.close();}});