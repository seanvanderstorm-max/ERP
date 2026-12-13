import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';

import {operatingExceptions} from './helpers/operating-exceptions.js';import {weeklyExceptions} from '../src/company-start/weekly-exceptions.js';
test('P9IN weekly exception packet keeps the current owner, exact source and authorized areas',async()=>{const db=await setupDatabase();try{const d=await operatingExceptions(db),f=await warehouseFrom(db);try{const r=await weeklyExceptions(db.pool,d.writer,branchAId);assert.equal(r.areas.length,4);const item=r.items.find(x=>x.id===d.dispute.id)!;assert.equal(item.owner,'Collections desk');assert.equal(item.revision,2);const light=await weeklyExceptions(db.pool,{...f.admin,grants:['jobs:read','leads:read']},branchAId);assert.deepEqual(light.areas,['sales']);assert.ok(!light.items.some(i=>i.id===item.id));await assert.rejects(weeklyExceptions(db.pool,f.admin,branchBId));}finally{await f.close();}}finally{await db.close();}});