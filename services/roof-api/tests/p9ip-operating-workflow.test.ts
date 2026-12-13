import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';

import {Pool} from 'pg';import {createHash,randomUUID} from 'node:crypto';import {approvedPilot,testScannerAssessment} from './helpers/approved-pilot.js';import {databaseEnvironment} from '../src/config.js';import {exportDevelopment} from '../scripts/export-development.js';import {verifyRestore} from '../scripts/verify-restore.js';import {createRecord} from '../src/commands/receipt.js';import {exportPilot,packetStatus,sealPilot} from '../src/company-start/pilot-packet.js';import {pilotCommand} from '../src/company-start/pilot-decisions.js';
test('P9IP reproduces identical approved packet bytes after an actual PostgreSQL backup and restore',async()=>{const db=await setupDatabase();let restored:Pool|undefined;try{const f=await approvedPilot(db);try{
 const r=await packetStatus(db.pool,f.writer,branchAId),cmd={headSha256:r.headSha256,revision:0,requestId:randomUUID()};assert.deepEqual(r.missing,[]);await sealPilot(db.pool,f.writer,branchAId,cmd);
 const before=await exportPilot(db.pool,f.writer,branchAId,1);assert.equal(createHash('sha256').update(before.contents).digest('hex'),before.sha256);assert.equal(JSON.parse(before.contents).mode,'rehearsal');assert.equal(JSON.parse(before.contents).decisions.length,5);
 await pilotCommand(db.pool,f.writer,branchAId,{action:'prepare',area:'sales',revision:2,requestId:randomUUID(),mode:'rehearsal',evidence:'Later trial',note:'New activity after sealing.'},testScannerAssessment());assert.ok((await packetStatus(db.pool,f.writer,branchAId)).missing.includes('sales'));assert.deepEqual(await exportPilot(db.pool,f.writer,branchAId,1),before);
 const request={kind:'customers' as const,key:'pilot-packet-restore-control',payload:{displayName:'Pilot restore control'}};await createRecord(db.pool,f.writer,request);
 const sourceControl=(await exportDevelopment(db.pool,f.writer)).sha256;await verifyRestore({context:f.writer,request,replaceSyntheticSchema:true,collectionCoverage:{mode:'legacy_not_checked'}});
 const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl);url.pathname='/'+cfg.restoreName;restored=new Pool({connectionString:url.href});
 assert.equal((await restored.query('SELECT current_database() AS name')).rows[0].name,cfg.restoreName);assert.equal((await createRecord(restored,f.writer,request)).replayed,true);
 assert.equal((await exportDevelopment(restored,f.writer)).sha256,sourceControl);assert.deepEqual(await exportPilot(restored,f.writer,branchAId,1),before);
 }finally{await f.close();}}finally{await restored?.end();await db.close();}});

