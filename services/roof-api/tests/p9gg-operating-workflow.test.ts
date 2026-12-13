import assert from 'node:assert/strict';
import test from 'node:test';
import {installmentFixture} from './helpers/collection-installment-workflow.js';
test('P9GG reminder and source agree after partial payment',async()=>{
 const f=await installmentFixture();try{
   const detail=(await f.getP('/'+f.promise.id)).json();assert.equal(detail.fulfillment.remainingCents,'3000');assert.equal(detail.fulfillment.matchedCents,'2000');
   const queue=await f.app.inject({url:'/v1/collections/follow-up-queue?branchId='+f.job.branchId+'&kind=promise&status=all&asOfDate=2020-02-28',headers:{authorization:'writer'}});
   assert.equal(queue.statusCode,200,queue.body);const row=queue.json().items.find((r:{recordId:string})=>r.recordId===f.promise.id);
   assert.equal(row.amountCents,'3000');assert.equal(row.apiPath,f.P+'/'+f.promise.id);
 }finally{await f.close();}
});