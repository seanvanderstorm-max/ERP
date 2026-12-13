import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {documentReviewFixture} from './helpers/document-review.js';
import {scannerAvailability,scannerQualification} from '../src/documents/service.js';
test('P9HT identifies scanner downtime without changing individual document verdicts',async()=>{const db=await setupDatabase();try{const f=await documentReviewFixture(db);assert.equal(f.quarantine.version.scanState,'quarantined');
 assert.equal(await scannerAvailability({}),'unconfigured');const down={name:'offline',scan:async()=>{throw Error('test offline')}};assert.equal(await scannerAvailability({scanner:down}),'unavailable');
 let calls=0;const ok={name:'test',scan:async()=>{calls++;return 'clean' as const;}};assert.deepEqual(await Promise.all([scannerAvailability({scanner:ok}),scannerAvailability({scanner:ok})]),['available','available']);assert.equal(calls,1);
 }finally{await db.close();}});

test('fresh pilot checks bypass and replace a cached scanner availability result',async()=>{
 let state:'clean'|'quarantined'='clean',identity='a'.repeat(64),calls=0;
 const scanner={name:'mutable-test-scanner',get qualificationIdentity(){return identity;},scan:async()=>{calls++;return state;}};
 const options={scanner};
 assert.equal(await scannerAvailability(options),'available');
 assert.deepEqual(await scannerQualification(options,'fresh'),{status:'available',identity});
 assert.equal(calls,2);
 state='quarantined';
 assert.equal(await scannerAvailability(options),'available','Ordinary readiness may reuse its bounded cache');
 assert.equal(calls,2);
 assert.equal(await scannerAvailability(options,'fresh'),'unavailable','Pilot authorization must observe current scanner failure');
 assert.equal(calls,3);
 assert.equal(await scannerAvailability(options),'unavailable','The fresh result replaces the stale cache');
 assert.equal(calls,3);
 state='clean';identity='b'.repeat(64);
 assert.deepEqual(await scannerQualification(options,'fresh'),{status:'available',identity},'The live qualification identity must be read after a fresh scan.');
 const unbound=await scannerQualification({scanner:{name:'unbound-test-scanner',scan:async()=> 'clean' as const}},'fresh');
 assert.equal(unbound.identity,null,'A clean scanner with no stable qualification identity is not identity-bound.');
});
