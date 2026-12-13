import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import type {RequestContext} from '../src/auth/context.js';
import type {V} from '../src/claims/amendment-base.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {uploadDocument} from '../src/documents/service.js';
import {createApp} from '../src/http/app.js';
import {signedJobBasePreservation} from '../src/wip/signed-job-base.js';
import {provisionMembership} from '../scripts/provision-identity.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';
import {fileHead} from './helpers/depreciation-file.js';

async function jobFixture(){
  const f=await manualClaimFixture({multiBranchWriters:true});
  try{
    const job=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,
      branchId:f.job.branchId,name:'Commercial reroof',number:'FRESH-309'}})).result.record;
    const actors:Record<string,RequestContext>={};
    const otherBranch=f.writer.branchIds.find(b=>b!==job.branchId)!;
    for(const [name,grants] of [['preparer',['contracts:create','documents:read']],['reviewer',['contracts:accept','documents:read']],
      ['restricted',['contracts:accept']],['offsite',['contracts:read']]] as const){
      const branchIds=[name==='offsite'?otherBranch:String(job.branchId)],permissions=['jobs:read','contracts:read',...grants];
      const m=await provisionMembership(f.db.owner,{issuer:'https://job-signed-base.example.test',subject:name,tenantId:f.writer.tenantId,entityId:f.writer.entityId,
        branchIds,grants:permissions,operator:'fixture',reason:'Verify the signed contract workflow without an insurance claim'});
      actors[name]={...f.writer,subject:m.id,branchIds,grants:permissions};
    }
    const app=createApp({pool:f.db.pool,authenticate:async token=>actors[token??'preparer']!}),path='/v1/jobs/'+job.id+'/signed-base';
    const get=(suffix='',actor='preparer')=>app.inject({url:path+suffix,headers:{authorization:actor}});
    const post=(payload:V,actor='preparer',key=randomUUID())=>app.inject({url:path,method:'POST',headers:{authorization:actor,'idempotency-key':key},payload});
    const record={action:'record',expectedRevision:0,expectedSha256:null,customerId:job.customerId,signer:'Authorized customer representative',
      contractReference:'Roof contract 309',convertedJobReference:'Work authorization 309',signedDate:f.day,originalAmountCents:'950000',
      evidence:{kind:'external_reference',reference:'Signed original in contract vault 309',sha256:'c'.repeat(64)}};
    return {...f,job,actors,otherBranch,record,get,post,close:async()=>{await app.close();await f.close();}};
  }catch(e){await f.close();throw e;}
}
function saved(r:{statusCode:number;body:string;json:()=>V}):V{assert.equal(r.statusCode,201,r.body);return r.json().event;}

test('a greenfield job with no insurance claim records a real signed base, pins it through review and retains the older exact edition',async()=>{
  const f=await jobFixture();
  try{
    const blank=(await f.get()).json();assert.equal(blank.base,null);assert.equal(blank.nativeConversion,null);assert.equal(blank.canRecord,true);
    assert.equal((await f.get('','offsite')).statusCode,404);
    const key=randomUUID(),draft=saved(await f.post(f.record,'preparer',key));
    assert.equal((await f.post(f.record,'preparer',key)).json().event.id,draft.id);
    const decision={action:'verify',...fileHead(draft),reviewNote:'Checked signed work authorization and contract price'};
    assert.equal((await f.post(decision)).statusCode,403);
    assert.equal((await f.get('','reviewer')).json().canReview,true);
    const verified=saved(await f.post(decision,'reviewer'));assert.equal(verified.provenance,'observed_external_signature');
    assert.equal((await f.get('/revisions/'+verified.revision)).json().base.sha256,verified.sha256);
    const successor=saved(await f.post({...f.record,...fileHead(verified),originalAmountCents:'965000'}));
    assert.equal(successor.previousSha256,verified.sha256);assert.equal((await f.get('/revisions/2')).json().base.originalAmountCents,'950000');
    assert.equal((await f.get('/revisions/99')).statusCode,404);
    assert.deepEqual((await f.get('/history?beforeRevision=3')).json().items.map((e:V)=>e.id),[verified.id,draft.id]);
    assert.equal((await f.get('/history?beforeRevision=no')).statusCode,400);
    await assert.rejects(editRecord(f.db.pool,f.writer,{kind:'jobs',id:f.job.id,expectedRevision:f.job.revision,payload:{branchId:f.otherBranch}}),
      {code:'JOB_IDENTITY_RETAINED'});
    const evidence=await withScope(f.db.pool,f.actors.reviewer!,c=>signedJobBasePreservation(c,f.actors.reviewer!),true);
    assert.deepEqual(evidence.map(v=>v.event.id),[draft.id,verified.id,successor.id]);
  }finally{await f.close();}
});

test('a cited private contract stays restricted without the document grant and cannot be replaced by a document from a different job',async()=>{
  const f=await jobFixture();
  try{
    async function document(jobId:string){
      const file=(await uploadDocument(f.db.pool,f.writer,{jobId,key:randomUUID(),filename:'commercial-roof-contract.pdf',mediaType:'application/pdf',
        bytes:Buffer.from('%PDF-1.4\nSigned contract fixture\n%%EOF')},{scanner:{name:'synthetic-clean',scan:async()=>'clean' as const}})).result;
      return {kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256};
    }
    const other=await document(f.claim.jobId as string);
    assert.equal((await f.post({...f.record,evidence:other})).statusCode,409);
    const evidence=await document(f.job.id),draft=saved(await f.post({...f.record,evidence}));
    const restricted=(await f.get('','restricted')).json();assert.equal(restricted.canReview,false);
    assert.deepEqual(restricted.base.evidence,{kind:'restricted'});assert.equal(restricted.base.sha256,draft.sha256);
    assert.equal((await f.get('/history','restricted')).json().items[0].evidenceRestricted,true);
    const cmd={action:'verify',...fileHead(draft),reviewNote:'Verified actual signed document'};
    assert.equal((await f.post(cmd,'restricted')).statusCode,403);
    const verified=saved(await f.post(cmd,'reviewer'));
    assert.deepEqual((await f.get('/revisions/'+verified.revision,'reviewer')).json().base.evidence,evidence);
    const redacted=await withScope(f.db.pool,f.actors.restricted!,c=>signedJobBasePreservation(c,f.actors.restricted!),true);
    assert.deepEqual(redacted.map(r=>r.sha256),[draft.sha256,verified.sha256]);
    assert.ok(!JSON.stringify(redacted).includes(evidence.versionId));
  }finally{await f.close();}
});
