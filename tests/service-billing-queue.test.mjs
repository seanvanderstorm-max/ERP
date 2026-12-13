import test from 'node:test';
import assert from 'node:assert/strict';
import {checkBillingQueue} from '../src/lib/service-billing-queue.mjs';

test('protected billing queue rejects out-of-scope, unordered or mismatched results',()=>{
  const ids=[crypto.randomUUID(),crypto.randomUUID()].sort(),ctx={branchIds:['north']};
  const rows=ids.map(ticketId=>({ticketId,jobId:crypto.randomUUID(),branchId:'north',subject:'Leak visit',jobNumber:'TX-8',
    ticketNumber:2,status:'open',flags:['unallocated'],totals:{actualCents:'6650',chargeCents:'0'}}));
  const opts={filter:'unallocated',status:'open',limit:2,cursor:null},page={items:rows,nextCursor:'cursor1'};
  checkBillingQueue(page,ctx,opts);
  assert.throws(()=>checkBillingQueue(page,{branchIds:['south']},opts));
  assert.throws(()=>checkBillingQueue(page,ctx,{...opts,filter:'held'}));
  assert.throws(()=>checkBillingQueue(page,ctx,{...opts,status:'closed'}));
  assert.throws(()=>checkBillingQueue(page,ctx,{...opts,cursor:'cursor1'}));
  assert.throws(()=>checkBillingQueue({...page,items:rows.toReversed()},ctx,opts));
});
