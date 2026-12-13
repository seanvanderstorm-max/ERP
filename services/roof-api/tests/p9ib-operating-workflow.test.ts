import assert from 'node:assert/strict';import test from 'node:test';import {setupDatabase} from './helpers/database.js';
import {assignedEvidenceFixture} from './helpers/assigned-evidence.js';import {evidenceCommand,evidenceRead} from '../src/supplement-evidence/service.js';
test('P9IB evidence owner scope is checked before paging and competing assignment fails',async()=>{const db=await setupDatabase();try{const f=await assignedEvidenceFixture(db),r=f.record;
 await evidenceCommand(db.pool,f.user,'update',{data:{...r.data,assigneeId:f.user.subject}},'claim-owner',r.id,1);
 const mine=await evidenceRead(db.pool,f.user,'queue',{mine:'1',limit:'1'}),other=await evidenceRead(db.pool,f.other,'queue',{mine:'1'});assert.equal(mine.items!.length,1);assert.equal(other.items!.length,0);
 await assert.rejects(evidenceCommand(db.pool,f.other,'update',{data:{...r.data,assigneeId:f.other.subject}},'take-claimed',r.id,2),{code:'REVISION_CONFLICT'});
 }finally{await db.close();}});