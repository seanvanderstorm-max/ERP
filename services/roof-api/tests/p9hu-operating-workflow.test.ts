import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {documentReviewFixture} from './helpers/document-review.js';
import {downloadDocument} from '../src/documents/service.js';
test('P9HU rejected and quarantined editions stay unavailable while a clean edition downloads',async()=>{const db=await setupDatabase();try{const f=await documentReviewFixture(db);
 const bad=await f.put('rejected.png',{scanner:{name:'fixture',scan:async()=>'rejected'}});for(const r of [bad,f.quarantine])await assert.rejects(downloadDocument(db.pool,f.writer,f.job.id,r.document.id,r.version.id,{}),{code:'DOCUMENT_QUARANTINED'});
 const ok=await downloadDocument(db.pool,f.writer,f.job.id,f.clean.document.id,f.clean.version.id,{});assert.ok(ok.bytes.length>0);
 }finally{await db.close();}});