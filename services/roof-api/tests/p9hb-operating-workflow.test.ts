import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {invoiceHistoryFixture} from './helpers/invoice-collection-history.js';
import {workspaceSearch,workspaceSearchOpen} from '../src/search/service.js';
test('P9HB restricted search contains minimal invoice identifiers and rechecks accounting access',async()=>{
 const db=await setupDatabase();try{const {a,writer}=await invoiceHistoryFixture(db),p=await workspaceSearch(db.pool,writer,{kind:'invoices',query:'INV-HISTORY-01'});
 const found=p.items[0]!;assert.equal(found.id,a.id);assert.equal(Object.hasOwn(found,'facts'),false);
 const detail=await workspaceSearchOpen(db.pool,writer,'invoices',found.id);assert.equal(detail.versionId,a.version);
 const narrow={...writer,branchIds:[]};assert.equal((await workspaceSearch(db.pool,narrow,{kind:'invoices',query:'INV-HISTORY-01'})).items.length,0);
 await assert.rejects(workspaceSearchOpen(db.pool,narrow,'invoices',a.id),{status:403});
 }finally{await db.close();}
});