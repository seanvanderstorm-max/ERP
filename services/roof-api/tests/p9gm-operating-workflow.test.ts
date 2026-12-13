import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {invoiceHistoryFixture} from './helpers/invoice-collection-history.js';
import {secondEmailJob} from './helpers/second-email-job.js';
test('P9GM comparison job resolves to a separate current customer and property',async()=>{
 const db=await setupDatabase();try{
 const d=await invoiceHistoryFixture(db),v=await secondEmailJob(db,d);assert.notEqual(v.job.customerId,d.f.job.customerId);
 assert.equal(v.customer.id,v.job.customerId);assert.equal(v.customer.displayName,'Casey Preview');assert.equal(v.job.name,'South Ridge repair');
 }finally{await db.close();}
});