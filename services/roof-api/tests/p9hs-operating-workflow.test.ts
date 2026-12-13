import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {receiptReviewFixture} from './helpers/forecast-receipt-review.js';
import {cashAttribution} from '../src/cash-forecasts/cash-attribution.js';
test('P9HS job and unassigned receipts add to control including overdue lines once',async()=>{const db=await setupDatabase();try{const f=await receiptReviewFixture(db);try{
 const data=await f.read(),row=data.cashAttribution.find((r:any)=>r.start==='2026-01-05'&&r.direction==='inflow');assert.equal(row.controlCents,'30000');assert.equal(row.assignedCents,'30000');
 const p={...data.plan,lines:[...data.plan.lines,{id:'manual',direction:'inflow',date:'2026-01-02',amountCents:'100',confidence:'expected'},{direction:'inflow',date:'2026-01-02',amountCents:'999',confidence:'scenario'}],weeks:[{...data.plan.weeks[0],inflowCents:'30100'}]};assert.equal(cashAttribution(p)[0]!.unassignedCents,'100');
 }finally{await f.close();}}finally{await db.close();}});