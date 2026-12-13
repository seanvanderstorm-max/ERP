import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {duplicateSupplierReferences} from './helpers/supplier-reference.js';
import {workspaceSearch,workspaceSearchOpen} from '../src/search/service.js';
import {purchaseOrderNumbers} from '../src/purchasing/po-numbers.js';
import {withScope} from '../src/db/scope.js';
test('P9HA issued PO number and branch remain pinned on open',async()=>{
 const db=await setupDatabase();try{
 const {f}=await duplicateSupplierReferences(db);const numbers=await withScope(db.pool,f.authorizer,c=>purchaseOrderNumbers(c,[f.prepared.id]));
 const page=await workspaceSearch(db.pool,f.authorizer,{kind:'orders',query:numbers.get(f.prepared.id)!});
 assert.equal(page.items.length,1);const row=page.items[0]!;const result=await workspaceSearchOpen(db.pool,f.authorizer,'orders',row.id);
 assert.equal(result.name,numbers.get(f.prepared.id));await assert.rejects(workspaceSearchOpen(db.pool,{...f.authorizer,branchIds:[]},'orders',row.id),{status:404});
 }finally{await db.close();}
});