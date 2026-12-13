import assert from 'node:assert/strict';
import test from 'node:test';
import {overdueFixture} from './helpers/overdue-installments.js';
import {weeklyCollections} from '../src/claim-collections/weekly-collections.js';
import {calendarDay} from '../src/supplements/package-submissions.js';
test('P9GO weekly flow reconciles recorded receipts and promises without backdating subsequent activity',async()=>{
 const f=await overdueFixture();try{
 const get=(day:string)=>weeklyCollections(f.db.pool,f.actors.writer!,String(f.job.branchId),day),now=calendarDay(new Date().toISOString(),'America/Chicago'),r=await get(now);
 assert.deepEqual([r.openingCents,r.addedCents,r.adjustedCents,r.settledCents,r.closingCents,r.openPromises,r.openDisputes],['0','6000','0','3000','3000',1,1]);
 const historical=await get('2020-03-01');assert.equal(historical.closingCents,'0');assert.equal(historical.openDisputes,0);
 }finally{await f.close();}
});