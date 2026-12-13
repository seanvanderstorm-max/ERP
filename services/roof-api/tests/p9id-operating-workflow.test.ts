import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {companyStart} from '../src/company-start/service.js';
test('P9ID role-specific setup excludes actions outside current membership',async()=>{const db=await setupDatabase();try{const f=await warehouseFrom(db);try{
 const r=await companyStart(db.pool,f.admin,branchAId);assert.ok(r.tasks.some(t=>t.key==='job'&&!t.done));
 const light=await companyStart(db.pool,{...f.admin,grants:['jobs:read','jobs:create']},branchAId);assert.deepEqual(light.tasks.map(t=>t.key),['job']);await assert.rejects(companyStart(db.pool,f.admin,branchBId));
 }finally{await f.close();}}finally{await db.close();}});