import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';

import {randomUUID} from 'node:crypto';import {pilotCommand,pilotSummary} from '../src/company-start/pilot-decisions.js';import {approvePilotCompanyData,testScannerAssessment} from './helpers/approved-pilot.js';
test('P9IO independent pilot review binds the exact evidence and preserves retries and exceptions',async()=>{const db=await setupDatabase();try{const f=await warehouseFrom(db);try{
 await approvePilotCompanyData(db,f.admin,f.reviewer);
 const cmd={area:'sales',action:'prepare',revision:0,requestId:randomUUID(),mode:'rehearsal',note:'Isolated sales rehearsal',evidence:'Fixture replay 23'},prepared=await pilotCommand(db.pool,f.admin,branchAId,cmd,testScannerAssessment());
 const act={area:'sales',action:'review',revision:1,requestId:randomUUID(),note:'Company inspection pending',decision:'deferred',preparedSha256:prepared.sha256};
 await assert.rejects(pilotCommand(db.pool,f.admin,branchAId,act,testScannerAssessment()),{code:'SEPARATE_REVIEWER_REQUIRED'});await assert.rejects(pilotCommand(db.pool,f.reviewer,branchAId,{...act,preparedSha256:'e'.repeat(64)},testScannerAssessment()),{code:'PILOT_CHANGED'});
 const decision=await pilotCommand(db.pool,f.reviewer,branchAId,act,testScannerAssessment());assert.equal(decision.facts.status,'deferred');assert.deepEqual(decision.facts.items,prepared.facts.items);assert.equal((await pilotCommand(db.pool,f.admin,branchAId,cmd,testScannerAssessment())).sha256,prepared.sha256);
 assert.equal((await pilotSummary(db.pool,f.admin,branchAId)).states.sales?.sha256,decision.sha256);await assert.rejects(pilotSummary(db.pool,f.admin,branchBId));}finally{await f.close();}}finally{await db.close();}});

