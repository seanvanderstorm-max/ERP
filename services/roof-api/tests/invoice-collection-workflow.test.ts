import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {invoiceHistoryFixture} from './helpers/invoice-collection-history.js';
import {invoiceCollectionTimeline} from '../src/claim-collections/invoice-collection-timeline.js';
test('P9GF two unpaid invoices on the same job have distinct collection histories',async()=>{
 const db=await setupDatabase();
 try{
  const {f,a,b,writer}=await invoiceHistoryFixture(db);
  const report=(inv:typeof a,customer=f.job.customerId)=>invoiceCollectionTimeline(db.pool,writer,f.job.id,inv.id,{version:inv.version,customer});
  assert.deepEqual((await report(a)).events.map(e=>e.action),['verify','record']);assert.deepEqual((await report(b)).events,[]);
  await assert.rejects(report(a,a.id),{status:404});
 }finally{await db.close();}
});
