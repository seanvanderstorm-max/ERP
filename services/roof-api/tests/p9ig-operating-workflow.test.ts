import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {startupVendors} from './helpers/startup-vendors.js';import {startDuplicates} from '../src/company-start/duplicates.js';
test('P9IG similar suppliers keep distinct identities with branch-scoped pagination',async()=>{const db=await setupDatabase();try{const f=await startupVendors(db);try{
 const q={kind:'supplier',term:'Tarrant Roofing Supply LLC',limit:'1'},a=await startDuplicates(db.pool,f.admin,branchAId,q),b=await startDuplicates(db.pool,f.admin,branchAId,{...q,afterId:a.nextAfterId});
 assert.equal(new Set([a.items[0].id,b.items[0].id]).size,2);assert.notEqual(a.items[0].detail,b.items[0].detail);await assert.rejects(startDuplicates(db.pool,f.admin,branchBId,q));
 }finally{await f.close();}}finally{await db.close();}});