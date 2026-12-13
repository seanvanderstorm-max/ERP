import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {claimCommand} from '../src/claims/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {contractCommand} from '../src/contracts/service.js';
import {uploadDocument} from '../src/documents/service.js';
import {customerAmendmentFixture} from './helpers/customer-amendment.js';
import {contractFixture,acceptance,newJob} from './helpers/contract-fixture.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('real signed-base observations and draft amendments preserve the independent review and exact supplement edition after source replacements',async()=>{
  const f=await customerAmendmentFixture();
  try{
    const {A,base,amendment,edition}=f,workspace=(await f.get(A)).json();
    assert.equal(workspace.nativeConversion,null);assert.equal(workspace.job.customerName,'Manual claim customer');
    assert.equal(base.provenance,'observed_external_signature');assert.equal(base.recordedBy,f.writer.subject);assert.equal(base.actor,f.reviewer.subject);
    assert.deepEqual(workspace.items,[amendment]);assert.deepEqual(amendment.base,base);assert.equal(amendment.status,'draft');assert.equal(amendment.financialEffect,'none');
    assert.equal(amendment.supplementEdition.sha256,edition.sha256);assert.equal(amendment.supplementEdition.sourceSha256,edition.sourceSha256);
    assert.equal((await f.get(A,'reader')).statusCode,403);assert.equal((await f.get(A,'offsite')).statusCode,404);
    assert.deepEqual((await f.get(A+'/editions')).json().items,[amendment.supplementEdition]);
    assert.deepEqual((await f.get(A+'/editions?afterId='+edition.id)).json().items,[]);
    const newBase={...f.baseInput,expectedRevision:2,expectedSha256:base.sha256,originalAmountCents:'220000',contractReference:'Different signed agreement'};
    for(const bad of [{customerId:randomUUID()},{signedDate:'9999-12-31'},{originalAmountCents:'12.3'},{evidence:{...f.baseInput.evidence,sha256:'unknown'}}])
      assert.equal((await f.post(A+'/base',{...newBase,...bad})).statusCode,400);
    const record=await f.post(A+'/base',newBase);assert.equal(record.statusCode,201,record.body);const updated=record.json().event;
    assert.equal((await f.post(A,{...f.draftInput,title:'New draft while review pending'})).statusCode,409);
    const bounced=await f.post(A+'/base',{action:'return',expectedRevision:3,expectedSha256:updated.sha256,reviewNote:'The amount differs from the signed page.'},randomUUID(),'reviewer');
    assert.equal(bounced.statusCode,201,bounced.body);assert.equal(bounced.json().event.status,'returned');
    await f.revise('New supplement edition');await f.prepare();
    assert.deepEqual((await f.get(A+'/'+amendment.amendmentId)).json().latest,amendment);
    assert.deepEqual((await f.get(A+'/'+amendment.amendmentId+'/history')).json().items,[amendment]);
    assert.deepEqual((await f.post(A,f.draftInput,f.draftKey)).json().event,amendment);
    assert.equal((await f.post(A,{...f.draftInput,title:'Different draft'},f.draftKey)).statusCode,409);
    const org=await claimsManifest(f.db.pool,f.writer);
    assert.deepEqual(org.customerAmendments?.map(x=>x.event),[amendment]);assert.equal(org.amendmentBases?.length,4);
    assert.deepEqual((await f.get(A+'/base/history')).json().items.map((x:{status:string})=>x.status),['returned','recorded','verified','recorded']);
  }finally{await f.close();}
});
test('a native synthetic conversion is visible as synthetic and cannot by itself start a customer amendment',async()=>{
  const f=await manualClaimFixture();
  try{
    const prior=await contractFixture(f.db),record=(await prior.record()).result.record;
    await contractCommand(f.db.pool,prior.reviewer,'accept',acceptance(record),'review-synthetic-source',record.id,1,prior.contractOptions);
    const {job,conversionId}=(await contractCommand(f.db.pool,prior.ctx,'convert',newJob('HV-CONVERSION'),'create-synthetic-job',record.id,2,prior.contractOptions)).result;
    const claim=(await claimCommand(f.db.pool,f.writer,'create',{jobId:job.id,jobRevision:job.revision,data:{...f.claimData,claimReference:'HV-SEE-SYNTHETIC'}},randomUUID())).result.record;
    const url='/v1/claims/'+claim.id+'/customer-amendments',read=await f.app.inject({url,headers:{authorization:'writer'}});
    assert.equal(read.statusCode,200,read.body);assert.equal(read.json().base,null);
    assert.deepEqual(read.json().nativeConversion,{contractId:record.id,conversionId,provenance:'synthetic_conversion',legalAccepted:false});
    const write=await f.app.inject({method:'POST',url,headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{baseRevision:1,baseSha256:'a'.repeat(64),supplementId:randomUUID(),editionRevision:1,editionSha256:'b'.repeat(64),title:'Synthetic only',description:'No externally signed base.'}});
    assert.equal(write.statusCode,409,write.body);
  }finally{await f.close();}
});
test('a private document base requires the correct job, clean version and matching retained bytes',async()=>{
  const f=await customerAmendmentFixture();
  try{
    const bytes=Buffer.from('%PDF-1.4\nSynthetic signed agreement source\n%%EOF\n'),hash=createHash('sha256').update(bytes).digest('hex');
    const upload={jobId:f.job.id,key:randomUUID(),filename:'signed.pdf',mediaType:'application/pdf',bytes};
    const clean={name:'clean-synthetic-test',scan:async()=>'clean' as const};
    const doc=(await uploadDocument(f.db.pool,f.writer,upload,{scanner:clean})).result;
    const quarantined=(await uploadDocument(f.db.pool,f.writer,{...upload,key:randomUUID()})).result;
    const shared=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,
      branchId:f.job.branchId,number:'OTHER-SIGNED',name:'Another job on the property'}})).result.record;
    const different=(await uploadDocument(f.db.pool,f.writer,{...upload,jobId:shared.id,key:randomUUID()},{scanner:clean})).result;
    const attachment=(d:typeof doc)=>({kind:'job_document',documentId:d.document.id,versionId:d.version.id,sha256:hash});
    const record={...f.baseInput,expectedRevision:2,expectedSha256:f.base.sha256,evidence:attachment(doc)};
    for(const evidence of [attachment(quarantined),attachment(different),{...record.evidence,sha256:'f'.repeat(64)}])
      assert.equal((await f.post(f.A+'/base',{...record,evidence})).statusCode,409);
    const saved=await f.post(f.A+'/base',record);assert.equal(saved.statusCode,201,saved.body);const observed=saved.json().event;
    const verified=await f.post(f.A+'/base',{action:'verify',expectedRevision:3,expectedSha256:observed.sha256,reviewNote:'Read the attached executed agreement.'},randomUUID(),'reviewer');
    assert.equal(verified.statusCode,201,verified.body);assert.deepEqual(verified.json().event.evidence,record.evidence);
    const pin={...f.draftInput,baseRevision:4,baseSha256:verified.json().event.sha256};
    assert.equal((await f.post(f.A,{...pin,supplementId:randomUUID()})).statusCode,404);
    assert.equal((await f.post(f.A,{...pin,editionSha256:'e'.repeat(64)})).statusCode,409);
    const result=await f.post(f.A,pin);assert.equal(result.statusCode,201,result.body);assert.deepEqual(result.json().event.base.evidence,record.evidence);
    assert.equal((await claimsManifest(f.db.pool,f.writer)).customerAmendments?.length,2);
  }finally{await f.close();}
});
