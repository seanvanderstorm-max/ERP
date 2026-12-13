import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {duplicateSupplierReferences} from './helpers/supplier-reference.js';
import {purchasingRead} from '../src/purchasing/service.js';
test('P9FL matching supplier references preserve separate suppliers and PO numbers across pages',async()=>{
  const db=await setupDatabase();
  try{
    const {f,reference}=await duplicateSupplierReferences(db);
    const page=async(afterId?:string)=>await purchasingRead(db.pool,f.ctx,'order','list',{limit:1,afterId}) as {records:Record<string,any>[];nextCursor:string|null};
    const first=await page(),second=await page(first.nextCursor!);
    const a=first.records[0]!,b=second.records[0]!;
    assert.deepEqual(a.supplierReferences,[reference]);assert.deepEqual(b.supplierReferences,[reference]);
    assert.notEqual(a.vendorId,b.vendorId);assert.notEqual(a.purchaseOrderNumber,b.purchaseOrderNumber);assert.equal(second.nextCursor,null);
  }finally{await db.close();}
});

test('P9FO supplier acknowledgment queue excludes the confirmed order sharing its reference',async()=>{
 const db=await setupDatabase();
 try{
   const {f}=await duplicateSupplierReferences(db,true);
   const page=await purchasingRead(db.pool,f.ctx,'order','list') as {records:Record<string,any>[]};
   assert.equal(page.records.length,2);
   assert.deepEqual(page.records.filter(r=>r.awaitingSupplierConfirmation).map(r=>r.id),[f.prepared.id]);
 }finally{await db.close();}
});
