import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createClamavScanner} from '../src/documents/clamav.js';
import {uploadDocument,downloadDocument} from '../src/documents/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {tenantAWriter,branchAId} from './helpers/principals.js';
import {setupDatabase} from './helpers/database.js';
import {fakeClamd,reply} from './helpers/clamav-fixture.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1kAAAAASUVORK5CYII=','base64');

test('document service preserves exact bytes, quarantine and idempotency using scanner protocol',async()=>{
 const db=await setupDatabase(),clean=await fakeClamd(reply('stream: OK\0')),infected=await fakeClamd(reply('stream: Test-Signature FOUND\0')),disconnected=await fakeClamd(s=>s.destroy());
 try{
  const ctx={...tenantAWriter,grants:[...tenantAWriter.grants,'documents:read','documents:upload','documents:delete']};
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'clamav-customer',payload:{displayName:'Synthetic scan customer'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'clamav-property',payload:{customerId:customer.id,addressLine1:'1 Example Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'clamav-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'SCAN-TEST',name:'Synthetic scan job'}})).result.record;
  const input={jobId:job.id,key:'clean-upload',filename:'roof.png',mediaType:'image/png',bytes:png};
  const options={scanner:createClamavScanner({port:clean.port})};
  const upload=await uploadDocument(db.pool,ctx,input,options);assert.equal(upload.result.version.scanState,'clean');assert.equal(upload.result.version.scanEngine,'clamav-instream');assert.equal(upload.result.version.sha256,createHash('sha256').update(png).digest('hex'));
  const replay=await uploadDocument(db.pool,ctx,input,options);assert.equal(replay.replayed,true);assert.deepEqual(replay.result,upload.result);assert.equal(clean.frames.length,1);
  assert.deepEqual((await downloadDocument(db.pool,ctx,job.id,upload.result.document.id,upload.result.version.id)).bytes,png);
  const rejected=(await uploadDocument(db.pool,ctx,{...input,key:'rejected'},{scanner:createClamavScanner({port:infected.port})})).result;assert.equal(rejected.version.scanState,'rejected');
  const quarantine=(await uploadDocument(db.pool,ctx,{...input,key:'disconnected'},{scanner:createClamavScanner({port:disconnected.port})})).result;assert.equal(quarantine.version.scanState,'quarantined');
  for(const result of [rejected,quarantine])await assert.rejects(downloadDocument(db.pool,ctx,job.id,result.document.id,result.version.id),{code:'DOCUMENT_QUARANTINED'});
 }finally{await clean.close();await infected.close();await disconnected.close();await db.close();}
});
