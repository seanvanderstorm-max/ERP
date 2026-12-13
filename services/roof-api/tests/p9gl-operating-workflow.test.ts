import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {invoiceHistoryFixture} from './helpers/invoice-collection-history.js';
test('P9GL selected invoice supplies its own reviewed edition and figures',async()=>{
 const db=await setupDatabase();try{
 const {f,a,b}=await invoiceHistoryFixture(db),first=await f.getBilling(a.id),second=await f.getBilling(b.id);
 assert.equal(first.state,'accepted');assert.equal(first.data.reference,'INV-HISTORY-01');assert.equal(first.packet.calculation.totalCents,'12600');assert.equal(first.effectiveRevision,first.revision);
 assert.notEqual(first.id,second.id);assert.notEqual(a.version,b.version);
 }finally{await db.close();}
});