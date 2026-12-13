import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {documentReviewFixture} from './helpers/document-review.js';
import {Pool} from 'pg';import {warehouseFrom} from './helpers/warehouse.js';import {exportDevelopment} from '../scripts/export-development.js';import {verifyRestore} from '../scripts/verify-restore.js';
import {createRecord} from '../src/commands/receipt.js';import {evidenceRecoveryBasis} from '../src/documents/recovery-basis.js';import {databaseEnvironment} from '../src/config.js';
test('P9IC real PostgreSQL restore reproduces content hashes, quarantined editions and retained daily references',async()=>{
 const db=await setupDatabase();let restored:Pool|undefined;try{const f=await documentReviewFixture(db),team=await warehouseFrom(db);try{
 await f.createField({...f.fieldData,documents:[{documentId:f.clean.document.id,versionId:f.clean.version.id}]});
 const request={kind:'customers' as const,key:'document-recovery-customer',payload:{displayName:'Document recovery control'}};await createRecord(db.pool,team.admin,request);
 const before=await evidenceRecoveryBasis(db.pool,team.admin);assert.ok(before.references>0);assert.ok(before.verdicts.some(v=>v.verdict==='quarantined'));
 const sourceControl=(await exportDevelopment(db.pool,team.admin)).sha256;await verifyRestore({context:team.admin,request,replaceSyntheticSchema:true,collectionCoverage:{mode:'legacy_not_checked'}});
 const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl);url.pathname='/'+cfg.restoreName;restored=new Pool({connectionString:url.href});
 assert.equal((await restored.query('SELECT current_database() AS name')).rows[0].name,cfg.restoreName);assert.equal((await createRecord(restored,team.admin,request)).replayed,true);
 assert.equal((await exportDevelopment(restored,team.admin)).sha256,sourceControl);
 assert.deepEqual(await evidenceRecoveryBasis(restored,team.admin),before);
 }finally{await team.close();}}finally{await restored?.end();await db.close();}
});