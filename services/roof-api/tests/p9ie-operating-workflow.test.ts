import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {companyStart,startBranch} from '../src/company-start/service.js';import {branchDate,recordStart} from '../src/company-start/journal.js';import {withScope} from '../src/db/scope.js';import {randomUUID} from 'node:crypto';
test('P9IE local business date and revision remain consistent over retries',async()=>{const db=await setupDatabase();try{const f=await warehouseFrom(db);try{
 const facts={zone:'America/Chicago',instant:'2026-01-01T05:30:00Z',businessDate:'2025-12-31'},key=randomUUID();assert.equal(branchDate(facts.zone,facts.instant),facts.businessDate);
 const save=(request:string)=>withScope(db.pool,f.admin,async c=>{const {now}=await startBranch(c,f.admin,branchAId,true);return recordStart(c,now,branchAId,'branch_clock',0,request,facts);});
 const first=await save(key);assert.equal((await save(key)).sha256,first.sha256);await assert.rejects(save(randomUUID()),{code:'REVISION_CONFLICT'});assert.equal((await companyStart(db.pool,f.admin,branchAId)).clock?.facts.zone,facts.zone);
 }finally{await f.close();}}finally{await db.close();}});