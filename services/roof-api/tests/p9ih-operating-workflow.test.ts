import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {intakeCandidates} from './helpers/intake-candidates.js';import {startDuplicates} from '../src/company-start/duplicates.js';
test('P9IH lookup preserves separate customers and exact property identifiers',async()=>{const db=await setupDatabase();try{const f=await intakeCandidates(db);try{
 const q={kind:'property',term:'101 Cypress St'},p=await startDuplicates(db.pool,f.admin,branchAId,q);assert.equal(p.items.length,2);assert.notEqual(p.items[0].detail,p.items[1].detail);
 assert.equal((await startDuplicates(db.pool,f.admin,branchAId,{kind:'customer',term:'Smith Roofing Group'})).items.length,2);
 await assert.rejects(startDuplicates(db.pool,{...f.admin,grants:f.admin.grants.filter(g=>g!=='customers:read')},branchAId,q));
 }finally{await f.close();}}finally{await db.close();}});