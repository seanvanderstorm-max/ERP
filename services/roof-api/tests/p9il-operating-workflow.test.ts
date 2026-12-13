import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';

import {receiptReviewFixture} from './helpers/forecast-receipt-review.js';import {jobSalesTrace} from '../src/company-start/job-sales-trace.js';
test('P9IL traces immutable contract editions and a single allocated customer receipt',async()=>{const db=await setupDatabase();try{const f=await receiptReviewFixture(db);try{
 const t=await jobSalesTrace(db.pool,f.admin,String(f.native.job.id));assert.equal(t.stages.length,7);assert.ok(t.stages.slice(1).every(s=>s.edition));assert.equal(t.invoices.length,1);assert.equal(t.invoices[0]!.totals.carrierCents,'12000');assert.equal(t.invoices[0]!.allocations[0]!.fundingId,f.receipt.id);assert.equal(t.bankClearanceVerified,false);
 await assert.rejects(jobSalesTrace(db.pool,{...f.admin,grants:f.admin.grants.filter(g=>g!=='leads:read')},String(f.native.job.id)));
 }finally{await f.close();}}finally{await db.close();}});