import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {pilotHistory} from '../src/company-start/pilot-decisions.js';
import {recordStart} from '../src/company-start/journal.js';

test('P12V pilot decision history is scoped, checksum-verified, and cursor-paginated',async()=>{
 const db=await setupDatabase();try{const f=await warehouseFrom(db);try{
  await withScope(db.pool,f.admin,async c=>{for(let revision=0;revision<27;revision++)await recordStart(c,f.admin,branchAId,'pilot_finance',revision,randomUUID(),{
   area:'finance',status:'deferred',mode:'rehearsal',evidence:'Synthetic pagination fixture',note:'No company records.',items:[],
  });});
  const first=await pilotHistory(db.pool,f.admin,branchAId,'finance');
  assert.equal(first.items.length,25);assert.deepEqual(first.items.map(e=>e.revision),Array.from({length:25},(_,i)=>27-i));
  assert.equal(first.nextBeforeRevision,3);assert.ok(first.items.every(e=>e.kind==='pilot_finance'&&/^[a-f0-9]{64}$/.test(e.sha256)));
  const second=await pilotHistory(db.pool,f.admin,branchAId,'finance',String(first.nextBeforeRevision));
  assert.deepEqual(second.items.map(e=>e.revision),[2,1]);assert.equal(second.nextBeforeRevision,null);
  await assert.rejects(()=>pilotHistory(db.pool,f.admin,branchBId,'finance'));
  assert.throws(()=>pilotHistory(db.pool,f.admin,branchAId,'not-an-area'),{code:'INVALID_PILOT'});
  assert.throws(()=>pilotHistory(db.pool,f.admin,branchAId,'finance','01'),{code:'INVALID_PILOT'});
 }finally{await f.close();}}finally{await db.close();}
});
