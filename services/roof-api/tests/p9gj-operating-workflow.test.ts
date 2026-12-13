import assert from 'node:assert/strict';
import test from 'node:test';
import {overdueFixture} from './helpers/overdue-installments.js';
test('P9GJ overdue reminder excludes settled installments and reconciles partial payments',async()=>{
 const f=await overdueFixture();try{
  const r=await f.app.inject({url:'/v1/collections/follow-up-queue?branchId='+f.job.branchId+'&kind=promise&status=overdue&asOfDate=2020-03-01',headers:{authorization:'writer'}});
  assert.equal(r.statusCode,200,r.body);const rows=r.json().items;assert.equal(rows.length,1);assert.equal(rows[0].recordId,f.promise.id);
  assert.deepEqual([rows[0].promisedCents,rows[0].matchedCents,rows[0].amountCents],['5000','2000','3000']);
 }finally{await f.close();}
});