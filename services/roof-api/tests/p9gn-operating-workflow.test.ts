import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {invoiceHistoryFixture} from './helpers/invoice-collection-history.js';
import {holdInvoice} from './helpers/hold-invoice.js';
import {invoiceReminderHolds} from '../src/claim-collections/invoice-reminder-holds.js';
test('P9GN active dispute holds only the matching invoice reminder',async()=>{
 const db=await setupDatabase();try{
 const d=await invoiceHistoryFixture(db);await holdInvoice(db.pool,d);
 const get=(i:typeof d.a)=>invoiceReminderHolds(db.pool,d.writer,d.f.job.id,i.id,i.version,d.f.job.customerId);
 assert.deepEqual((await get(d.a)).holds.map(h=>[h.reason,h.nextDate]),[['Measurement under review',d.f.day]]);assert.deepEqual((await get(d.b)).holds,[]);
 }finally{await db.close();}
});