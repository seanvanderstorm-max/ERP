import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {materialReceiptFixture} from './helpers/material-receipt-fixture.js';
import {recordPromise,deliveryPromises} from '../src/purchasing/promises.js';

test('P9FM separate split shipment windows bind to the issued edition and respect its quantity',async()=>{
  const db=await setupDatabase();
  try{
    const f=await materialReceiptFixture(db);
    const input={purchaseRevision:f.ack.purchaseRevision,shipmentRef:'Truck A',lineKey:'roof',quantity:'4',windowStart:'2026-11-26',windowEnd:'2026-11-27',confirmationSource:'Supplier dispatch desk'};
    const save=(key:string,body=input)=>recordPromise(db.pool,f.writer,f.ack.id,body,key);
    const first=await save('first');
    assert.equal(first.record.promisedQuantity,'4');assert.equal((await save('first')).record.id,first.record.id);
    await assert.rejects(save('wrong',{...input,purchaseRevision:1}),{code:'STALE_SOURCE'});
    await assert.rejects(save('first',{...input,quantity:'5'}),{code:'IDEMPOTENCY_CONFLICT'});
    assert.equal((await save('second',{...input,shipmentRef:'Truck B',quantity:'7'})).record.shipmentRef,'Truck B');
    await assert.rejects(save('third',{...input,shipmentRef:'Truck C',quantity:'0.1'}),{code:'QUANTITY_EXCEEDED'});
    const {records}=await deliveryPromises(db.pool,f.writer,f.ack.id);assert.equal(records.length,2);
  }finally{await db.close();}
});

test('P9FN revised promise dates preserve the original and reject competing stale changes',async()=>{
 const db=await setupDatabase();
 try{
   const f=await materialReceiptFixture(db),input={purchaseRevision:f.ack.purchaseRevision,shipmentRef:'Truck A',lineKey:'roof',quantity:'4',windowStart:'2026-12-01',windowEnd:'2026-12-02',confirmationSource:'Original phone call'};
   const first=await recordPromise(db.pool,f.writer,f.ack.id,input,'initial');
   const amend={...input,promiseId:first.record.id,expectedRevision:1,windowEnd:'2026-12-03',confirmationSource:'Written dispatch update'};
   const revised=await recordPromise(db.pool,f.receiptReviewer,f.ack.id,amend,'update-window');
   assert.equal(revised.record.revision,2);assert.equal((await recordPromise(db.pool,f.receiptReviewer,f.ack.id,amend,'update-window')).replayed,true);
   await assert.rejects(recordPromise(db.pool,f.writer,f.ack.id,{...amend,windowEnd:'2026-12-04'},'old-edition'),{code:'REVISION_CONFLICT'});
   const evidence=await deliveryPromises(db.pool,f.writer,f.ack.id);assert.equal(evidence.records.length,1);
   assert.deepEqual(evidence.history.map(r=>[r.revision,r.windowEnd,r.confirmationSource,r.actorId]),[[1,input.windowEnd,input.confirmationSource,f.writer.subject],[2,amend.windowEnd,amend.confirmationSource,f.receiptReviewer.subject]]);
 }finally{await db.close();}
});

test('P9FP effective receipts offset only due confirmed units on the same job and material',async()=>{
 const db=await setupDatabase();
 try{
   const f=await materialReceiptFixture(db),{jobDeliveries}=await import('../src/purchasing/job-deliveries.js');
   const input={purchaseRevision:f.ack.purchaseRevision,shipmentRef:'First truck',lineKey:'roof',quantity:'7',windowStart:'2026-12-01',windowEnd:'2026-12-02',confirmationSource:'Warehouse dispatcher'};
   await recordPromise(db.pool,f.writer,f.ack.id,input,'first-window');
   await recordPromise(db.pool,f.writer,f.ack.id,{...input,shipmentRef:'Next truck',quantity:'4',windowStart:'2026-12-04',windowEnd:'2026-12-04'},'second-window');
   const receipt=await f.create();await f.accept(receipt.result.record.id);
   const onTime=await jobDeliveries(db.pool,f.writer,f.job.id,'2026-12-02');assert.deepEqual(onTime.records,[]);
   const overdue=await jobDeliveries(db.pool,f.writer,f.job.id,'2026-12-03');assert.equal(overdue.records.length,1);
   assert.deepEqual([overdue.records[0]!.due,overdue.records[0]!.retained,overdue.records[0]!.overdue],['7','5','2']);
 }finally{await db.close();}
});

test('P9FQ accepted shortage decisions do not count as physical deliveries',async()=>{
 const db=await setupDatabase();
 try{
   const {reviewedShortage}=await import('./helpers/reviewed-shortage.js'),{orderLineBalances}=await import('../src/purchasing/job-deliveries.js');
   const f=await reviewedShortage(db),report=await orderLineBalances(db.pool,f.writer,f.ack.id),line=report.lines[0];
   assert.deepEqual([line.ordered,line.retained,line.unreceived,line.shortages[0].resolved],['11','5','6','2']);
 }finally{await db.close();}
});

test('P9FR only reviewed supplier receipts remove dispatched quantities from the return queue',async()=>{
 const db=await setupDatabase();
 try{
   const {dispatchedReturn}=await import('./helpers/dispatched-return.js'),{caseRead}=await import('../src/delivery-resolution/service.js');
   const f=await dispatchedReturn(db);
   const pending=async()=>((await caseRead(db.pool,f.writer,'list')) as {records:Record<string,any>[]}).records[0]!.awaitingSupplierReceipt;
   assert.equal(await pending(),'1');await f.acknowledge();assert.equal(await pending(),'0');
 }finally{await db.close();}
});

test('P9FT only approved bookings whose required receipt line lost coverage are flagged',async()=>{
 const db=await setupDatabase();
 try{
   const {correctedBookingMaterial}=await import('./helpers/corrected-booking-material.js'),{affectedBookings}=await import('../src/purchasing/job-deliveries.js');
   const {f,plan,correct}=await correctedBookingMaterial(db),read=()=>affectedBookings(db.pool,f.writer,f.ack.id);
   assert.deepEqual((await read()).records,[]);await correct();const flagged=(await read()).records;assert.equal(flagged.length,1);
   assert.deepEqual([flagged[0]!.planId,flagged[0]!.required,flagged[0]!.approvedUsable,flagged[0]!.currentUsable],[plan.id,'4','4','2']);
 }finally{await db.close();}
});

test('P9FU a supplier acknowledgment never removes the same dispatched unit from the job twice',async()=>{
 const db=await setupDatabase();
 try{
   const {dispatchedReturn}=await import('./helpers/dispatched-return.js'),{orderLineBalances}=await import('../src/purchasing/job-deliveries.js');
   const f=await dispatchedReturn(db),report=()=>orderLineBalances(db.pool,f.writer,f.ack.id);
   const first=await report();assert.equal(first.purchaseOrderNumber,f.receipt.purchaseOrderNumber);assert.equal(first.slips[0]!.reference,f.data.packingSlipRef);
   const line=first.lines[0];assert.deepEqual([line.retained,line.dispatched,line.supplierReceived,line.atJobAfterReturns,line.unreceived],['5','1','0','4','6']);
   await f.acknowledge();const next=(await report()).lines[0];assert.deepEqual([next.dispatched,next.supplierReceived,next.atJobAfterReturns,next.unreceived],['1','1','4','6']);
 }finally{await db.close();}
});
