import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {inspectionFixture} from './helpers/inspection-fixture.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';
import {inspectionCommand,inspectionRead} from '../src/inspections/service.js';
import {branchA2Id,tenantBWriter} from './helpers/principals.js';
import {operatingGrants} from '../scripts/provision-identity.js';

test('inspection private evidence has exclusive ownership, quarantine, retained versions and completion freeze',async()=>{
 const db=await setupDatabase(),f=await inspectionFixture(db);let principal=f.ctx;
 const authenticate=async(h:string|undefined)=>{if(h!=='Bearer media')throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;};
 const app=createApp({pool:db.pool,authenticate}),clean=createApp({pool:db.pool,authenticate,documents:{scanner:{name:'controlled-inspection-test',scan:async()=> 'clean'}}});
 const base=`/v1/inspections/${f.inspection.id}/documents`,headers={authorization:'Bearer media'},bytes=Buffer.from('%PDF-1.7\nSynthetic inspection evidence\n%%EOF\n');
 const uploadHeaders={...headers,'content-type':'application/octet-stream','idempotency-key':'inspection-media','x-document-name':'inspection.pdf','x-document-type':'application/pdf'};
 try{
  assert.equal((await app.inject({method:'POST',url:base,headers:{'content-type':'application/octet-stream'},payload:bytes})).statusCode,401);
  const upload=await app.inject({method:'POST',url:base,headers:uploadHeaders,payload:bytes});assert.equal(upload.statusCode,201,upload.body);const doc=upload.json().document;
  assert.equal(doc.inspectionId,f.inspection.id);assert.equal(doc.jobId,null);assert.equal(upload.json().version.scanState,'quarantined');
  assert.deepEqual((await app.inject({method:'POST',url:base,headers:uploadHeaders,payload:bytes})).json(),upload.json());
  assert.equal((await app.inject({method:'GET',url:`${base}/${doc.id}/versions/${upload.json().version.id}/content`,headers})).statusCode,409);
  const append=await clean.inject({method:'POST',url:`${base}/${doc.id}/versions`,headers:{...uploadHeaders,'idempotency-key':'inspection-media-v2','if-match':'1'},payload:bytes});assert.equal(append.statusCode,201,append.body);assert.equal(append.json().version.number,2);
  const contentUrl=`${base}/${doc.id}/versions/${append.json().version.id}/content`;
  const downloaded=await clean.inject({method:'GET',url:contentUrl,headers});assert.equal(downloaded.statusCode,200);assert.deepEqual(downloaded.rawPayload,bytes);assert.match(downloaded.headers['content-disposition'] as string,/attachment/);
  assert.equal((await app.inject({method:'GET',url:`/v1/jobs/${f.inspection.id}/documents/${doc.id}/versions`,headers})).statusCode,404);
  principal={...f.ctx,branchIds:[branchA2Id]};assert.equal((await app.inject({method:'GET',url:contentUrl,headers})).statusCode,404);
  principal={...tenantBWriter,grants:[...operatingGrants]};assert.equal((await app.inject({method:'GET',url:contentUrl,headers})).statusCode,404);principal=f.ctx;
  await inspectionCommand(db.pool,f.ctx,'update',{observedDate:'2026-10-17',findings:f.findings,answers:f.answers},'inspection-media-findings',f.inspection.id,1);
  const completed=await inspectionCommand(db.pool,f.ctx,'complete',{reviewOutcome:'ready_for_estimate',reviewNotes:'Reviewed evidence'},'inspection-media-complete',f.inspection.id,2);
  assert.equal(completed.result.record.media.length,2);assert.equal(completed.result.record.media[1].sha256,append.json().version.sha256);
  const closedReplay=await app.inject({method:'POST',url:base,headers:uploadHeaders,payload:bytes});assert.equal(closedReplay.statusCode,200,closedReplay.body);assert.deepEqual(closedReplay.json(),upload.json());
  assert.equal((await inspectionRead(db.pool,f.ctx,'history',{id:f.inspection.id})).records.length,3);
  assert.equal((await app.inject({method:'POST',url:base,headers:{...uploadHeaders,'idempotency-key':'closed-upload'},payload:bytes})).statusCode,409);
  assert.equal((await app.inject({method:'DELETE',url:`${base}/${doc.id}`,headers:{...headers,'if-match':'2'}})).statusCode,409);
  await inspectionCommand(db.pool,f.ctx,'reopen',{reason:'Additional field evidence'},'inspection-media-reopen',f.inspection.id,3);
  assert.equal((await app.inject({method:'DELETE',url:`${base}/${doc.id}`,headers:{...headers,'if-match':'2'}})).statusCode,204);
  assert.equal((await app.inject({method:'GET',url:base,headers})).json().records.length,0);
  const history=await inspectionRead(db.pool,f.ctx,'history',{id:f.inspection.id});assert.equal(history.records[2].afterSnapshot.media.length,2);
 }finally{await app.close();await clean.close();await db.close();}
});
