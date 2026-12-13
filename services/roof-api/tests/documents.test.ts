import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createApp} from '../src/http/app.js';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest,tenantAWriter,tenantBWriter,tenantAOtherEntity,branchAId,branchA2Id} from './helpers/principals.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {ApiError} from '../src/domain/errors.js';
import type {RequestContext} from '../src/auth/context.js';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
export const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1kAAAAASUVORK5CYII=','base64');
export const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
export const documentContext={...tenantAWriter,grants:[...tenantAWriter.grants,'documents:read','documents:upload','documents:delete']};
export async function jobFixture(pool:Parameters<typeof createRecord>[0],ctx=tenantAWriter){
  const customer=(await createRecord(pool,ctx,{kind:'customers',key:'doc-customer',payload:{displayName:'Synthetic document owner'}})).result.record;
  const property=(await createRecord(pool,ctx,{kind:'properties',key:'doc-property',payload:{customerId:customer.id,addressLine1:'1 Synthetic Document',city:'Austin',stateCode:'TX',postalCode:'00750'}})).result.record;
  return (await createRecord(pool,ctx,{kind:'jobs',key:'doc-job',payload:{customerId:customer.id,propertyId:property.id,branchId:ctx.branchIds[0]!,number:'DOC-1',name:'Synthetic private document job'}})).result.record;
}

test('private document routes reject anonymous access before reading content',async()=>{
  const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:authenticateTest});
  try{
    const url=`/v1/jobs/${randomUUID()}/documents`;
    assert.equal((await app.inject(url)).statusCode,401);
    assert.equal((await app.inject({method:'POST',url,headers:{'content-type':'application/octet-stream'},payload:Buffer.alloc(5*1024*1024+1)})).statusCode,401);
  }finally{await app.close();await db.close();}
});

test('document storage adapters receive canonical private tenant and entity object keys',async()=>{
  const {privateDocumentObjectRef,postgresContentStore,uploadDocument,downloadDocument}=await import('../src/documents/service.js');
  const db=await setupDatabase();
  try{
    const job=await jobFixture(db.pool),ctx=documentContext,refs:Parameters<typeof postgresContentStore.put>[1][]=[];
    const store={
      async put(client:Parameters<typeof postgresContentStore.put>[0],ref:Parameters<typeof postgresContentStore.put>[1],bytes:Buffer){
        refs.push(ref);return postgresContentStore.put(client,ref,bytes);
      },
      async get(client:Parameters<typeof postgresContentStore.get>[0],ref:Parameters<typeof postgresContentStore.get>[1]){
        refs.push(ref);return postgresContentStore.get(client,ref);
      },
    };
    const uploaded=await uploadDocument(db.pool,ctx,{jobId:job.id,key:'tenant-key-contract',filename:'scope.png',mediaType:'image/png',bytes:png},
      {store,scanner:{name:'scope-contract-test',async scan(){return 'clean';}}});
    await downloadDocument(db.pool,ctx,job.id,uploaded.result.document.id,uploaded.result.version.id,{store});
    assert.equal(refs.length,2);
    const expected=`v1/tenants/${ctx.tenantId.toLowerCase()}/entities/${ctx.entityId.toLowerCase()}/document-content/${refs[0]!.objectId}`;
    assert.equal(refs[0]!.key,expected);assert.equal(refs[1]!.key,expected);
    const otherTenant=privateDocumentObjectRef(tenantBWriter,refs[0]!.objectId);
    const otherEntity=privateDocumentObjectRef(tenantAOtherEntity,refs[0]!.objectId);
    assert.notEqual(otherTenant.key,expected);assert.notEqual(otherEntity.key,expected);
    assert.throws(()=>privateDocumentObjectRef(ctx,'../../shared/object'),{code:'CONTENT_INTEGRITY'});
  }finally{await db.close();}
});

test('parallel connections serialize document retries and revisions; integrity failures fail closed',async()=>{
  const {uploadDocument,downloadDocument,postgresContentStore}=await import('../src/documents/service.js');
  const db=await setupDatabase(),workers=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
  try{
    const job=await jobFixture(db.pool),ctx=documentContext;
    const input={jobId:job.id,key:'parallel-first',filename:'inspection.png',mediaType:'image/png',bytes:png};
    let scans=0;const scanner={name:'controlled-test-scanner',async scan(){scans++;return 'clean' as const;}};
    const attempts=await Promise.all([uploadDocument(workers,ctx,input,{scanner}),uploadDocument(workers,ctx,input,{scanner}),uploadDocument(workers,ctx,input,{scanner})]);
    assert.equal(attempts.filter(a=>!a.replayed).length,1);assert.equal(scans,1);assert.deepEqual(attempts[0]!.result,attempts[1]!.result);
    const first=attempts[0]!.result;
    const changes=await Promise.allSettled(['append-a','append-b'].map(key=>uploadDocument(workers,ctx,{...input,key,documentId:first.document.id,expectedRevision:1},{scanner})));
    assert.equal(changes.filter(a=>a.status==='fulfilled').length,1);assert.equal(changes.filter(a=>a.status==='rejected'&&(a.reason as ApiError).status===409).length,1);
    const unavailable=await uploadDocument(db.pool,ctx,{...input,key:'scanner-unavailable'},{scanner:{name:'unavailable-test-scanner',async scan(){throw Error('synthetic scanner outage');}}});
    assert.equal(unavailable.result.version.scanState,'quarantined');
    await assert.rejects(downloadDocument(db.pool,ctx,job.id,unavailable.result.document.id,unavailable.result.version.id),e=>(e as ApiError).status===409);
    await assert.rejects(downloadDocument(db.pool,ctx,job.id,first.document.id,first.version.id,{store:{...postgresContentStore,async get(){return Buffer.from('corrupt');}}}),e=>(e as ApiError).code==='CONTENT_INTEGRITY');
    assert.equal(await withScope(db.pool,tenantBWriter,async c=>(await c.query('SELECT id FROM roof_ops.document_content')).rowCount),0);
    await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));
    await assert.rejects(downloadDocument(db.pool,ctx,job.id,first.document.id,first.version.id),e=>(e as ApiError).status===404);
    await withScope(db.owner,ctx,async c=>{await c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]);await c.query("UPDATE roof_ops.job SET state='archived' WHERE id=$1",[job.id]);});
    await assert.rejects(uploadDocument(db.pool,ctx,{...input,key:'archived'}),e=>(e as ApiError).code==='JOB_ARCHIVED');
    assert.deepEqual((await downloadDocument(db.pool,ctx,job.id,first.document.id,first.version.id)).bytes,png);
  }finally{await workers.end();await db.close();}
});

test('document uploads are atomic, scoped, versioned, idempotent and quarantined by default',async()=>{
  const {uploadDocument,listDocuments,listVersions,downloadDocument,retireDocument,postgresContentStore,MAX_DOCUMENT_BYTES}=await import('../src/documents/service.js');
  const db=await setupDatabase();
  try{
    const job=await jobFixture(db.pool),ctx=documentContext;
    const request={jobId:job.id,key:'doc-first',filename:'Roof inspection.png',mediaType:'image/png',bytes:png};
    const first=await uploadDocument(db.pool,ctx,request);
    assert.equal(first.result.version.scanState,'quarantined');
    const documentId=first.result.document.id,versionId=first.result.version.id;
    await assert.rejects(downloadDocument(db.pool,ctx,job.id,documentId,versionId),e=>(e as ApiError).status===409);
    const retries=await Promise.all([uploadDocument(db.pool,ctx,request),uploadDocument(db.pool,ctx,request)]);
    assert.ok(retries.every(r=>r.replayed));assert.deepEqual(retries[0]!.result,first.result);
    assert.equal((await listVersions(db.pool,ctx,job.id,documentId)).records.length,1);
    await assert.rejects(uploadDocument(db.pool,ctx,{...request,filename:'changed.png'}),e=>(e as ApiError).status===409);
    for(const other of [tenantAWriter,{...ctx,branchIds:[branchA2Id]},{...tenantBWriter,grants:ctx.grants},{...tenantAOtherEntity,grants:ctx.grants}]){
      await assert.rejects(listDocuments(db.pool,other,job.id));
      await assert.rejects(uploadDocument(db.pool,other,request));
    }
    for(const invalid of [
      {...request,key:'traversal',filename:'../secret.png'},
      {...request,key:'header',filename:'evil\r\nX-Evil.png'},
      {...request,key:'mismatch',mediaType:'application/pdf'},
      {...request,key:'html',filename:'attack.html',mediaType:'text/html',bytes:Buffer.from('<script>bad</script>')},
      {...request,key:'empty',bytes:Buffer.alloc(0)},
      {...request,key:'oversize',bytes:Buffer.alloc(MAX_DOCUMENT_BYTES+1)},
    ])await assert.rejects(uploadDocument(db.pool,ctx,invalid));
    const counts=async()=>withScope(db.pool,ctx,async c=>{
      const out:Record<string,number>={};for(const t of ['document','document_version','document_content','document_receipt','document_audit'])out[t]=(await c.query(`SELECT count(*)::int AS n FROM roof_ops.${t}`)).rows[0].n;return out;
    });
    const before=await counts();
    await assert.rejects(uploadDocument(db.pool,ctx,{...request,key:'interrupted'}, {store:{...postgresContentStore,async put(...args){await postgresContentStore.put(...args);throw Error('synthetic interrupted write');}}}));
    assert.deepEqual(await counts(),before);
    const clean={name:'controlled-test-scanner',scan:async()=> 'clean' as const};
    const second=await uploadDocument(db.pool,ctx,{...request,key:'doc-second',documentId,expectedRevision:1,filename:'Roof contract.pdf',mediaType:'application/pdf',bytes:pdf},{scanner:clean});
    assert.equal(second.result.version.number,2);assert.equal(second.result.document.revision,2);
    const read=await downloadDocument(db.pool,ctx,job.id,documentId,second.result.version.id);
    assert.deepEqual(read.bytes,pdf);assert.equal(read.version.sha256,createHash('sha256').update(pdf).digest('hex'));
    const versions=await listVersions(db.pool,ctx,job.id,documentId);assert.equal(versions.records.length,2);
    assert.ok(versions.records.some(v=>v.id===versionId&&v.filename==='Roof inspection.png'));
    await assert.rejects(uploadDocument(db.pool,ctx,{...request,key:'stale-version',documentId,expectedRevision:1}),e=>(e as ApiError).status===409);
    await assert.rejects(retireDocument(db.pool,ctx,job.id,documentId,1),e=>(e as ApiError).status===409);
    await retireDocument(db.pool,ctx,job.id,documentId,2);
    assert.equal((await listDocuments(db.pool,ctx,job.id)).records.length,0);
    await assert.rejects(downloadDocument(db.pool,ctx,job.id,documentId,second.result.version.id),e=>(e as ApiError).status===404);
    await assert.rejects(uploadDocument(db.pool,ctx,request),e=>(e as ApiError).status===404);
    const retained=await counts();assert.equal(retained.document_content,2);assert.equal(retained.document_version,2);assert.equal(retained.document_audit,4); // two uploads, one read, one retirement
    await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.document_content')),/permission denied/i);
    await assert.rejects(withScope(db.pool,ctx,c=>c.query("UPDATE roof_ops.document_version SET filename='tampered'")),/permission denied/i);
    await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.document_audit')),/permission denied/i);
  }finally{await db.close();}
});

test('private binary HTTP downloads are attachments; invalid and unscanned files never download',async()=>{
  const db=await setupDatabase();let actor:RequestContext=documentContext;
  const app=createApp({pool:db.pool,authenticate:async authorization=>{if(authorization!=='Bearer document-test')throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return actor;},documents:{scanner:{name:'controlled-test-scanner',scan:async bytes=>bytes.includes(Buffer.from('BLOCKED'))?'rejected':'clean'}}});
  try{
    const job=await jobFixture(db.pool),url=`/v1/jobs/${job.id}/documents`;
    const headers={authorization:'Bearer document-test','content-type':'application/octet-stream','x-document-name':'inspection.png','x-document-type':'image/png','idempotency-key':'http-document'};
    const first=await app.inject({method:'POST',url,headers,payload:png});assert.equal(first.statusCode,201,first.body);
    const body=first.json(),content=`${url}/${body.document.id}/versions/${body.version.id}/content`;
    assert.ok(!first.body.includes('objectId'));assert.ok(!first.body.includes('contentBytes'));
    const read=await app.inject({url:content,headers:{authorization:headers.authorization}});
    assert.equal(read.statusCode,200);assert.deepEqual(read.rawPayload,png);assert.match(String(read.headers['content-disposition']),/^attachment;/);assert.equal(read.headers['cache-control'],'no-store');assert.equal(read.headers['x-content-type-options'],'nosniff');assert.equal(read.headers['content-type'],'application/octet-stream');
    actor={...actor,branchIds:[branchA2Id]};assert.equal((await app.inject({url:content,headers})).statusCode,404);
    actor={...actor,branchIds:[branchAId],grants:tenantAWriter.grants};assert.equal((await app.inject({url:content,headers})).statusCode,403);
    assert.equal((await app.inject({method:'POST',url,headers,payload:png})).statusCode,403);
    actor=documentContext;
    assert.equal((await app.inject({method:'POST',url,headers,payload:Buffer.alloc(5*1024*1024+1)})).statusCode,413);
    assert.equal((await app.inject({method:'POST',url,headers:{...headers,'content-type':'application/json'},payload:{tenantId:tenantBWriter.tenantId}})).statusCode,415);
    const blocked=await app.inject({method:'POST',url,headers:{...headers,'idempotency-key':'blocked'},payload:Buffer.concat([png,Buffer.from('BLOCKED')])});assert.equal(blocked.statusCode,201);
    const denied=blocked.json();assert.equal(denied.version.scanState,'rejected');
    assert.equal((await app.inject({url:`${url}/${denied.document.id}/versions/${denied.version.id}/content`,headers})).statusCode,409);
    assert.equal((await app.inject({method:'POST',url:`${url}/${body.document.id}/versions`,headers:{...headers,'idempotency-key':'no-revision'},payload:png})).statusCode,400);
    const added=await app.inject({method:'POST',url:`${url}/${body.document.id}/versions`,headers:{...headers,'idempotency-key':'http-version-2','if-match':'"1"'},payload:png});assert.equal(added.statusCode,201,added.body);
    assert.equal((await app.inject({url:`${url}/${body.document.id}/versions`,headers})).json().records.length,2);
    actor={...documentContext,grants:['jobs:read','documents:read']};
    const head=await app.inject({method:'HEAD',url:content,headers});assert.equal(head.statusCode,200);assert.equal(head.rawPayload.length,0);
    actor=documentContext;
    assert.equal((await app.inject({method:'DELETE',url:`${url}/${body.document.id}`,headers:{authorization:headers.authorization,'if-match':'2'}})).statusCode,204);
    assert.equal((await app.inject({url:content,headers})).statusCode,404);
    const address=await app.listen({host:'127.0.0.1',port:0});assert.equal((await fetch(address+content)).status,401);
  }finally{await app.close();await db.close();}
});
