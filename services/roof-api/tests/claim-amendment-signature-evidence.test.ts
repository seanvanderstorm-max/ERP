import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {uploadDocument} from '../src/documents/service.js';
import {presentedAmendmentFixture} from './helpers/presented-amendment.js';

test('the signed copy and presented original keep their distinct digests and only independent verification establishes signed customer status',async()=>{
  const f=await presentedAmendmentFixture();
  try{
    const D=f.amendPath+'/customer-decisions',p=f.presentation;
    const later=await f.post(f.P,{...f.presentationCmd,expectedRevision:1,expectedSha256:p.sha256,channel:'in_person',recipientName:'Synthetic customer',sourceReference:'Reception desk receipt'});
    assert.equal(later.statusCode,201,later.body);const p2=later.json().event;
    const original={action:'record_signature',expectedRevision:0,expectedSha256:null,presentationRevision:p.revision,presentationSha256:p.sha256,contentSha256:p.contentSha256,
      signerName:'SYNTHETIC   customer',signedDate:p.presentedDate,evidence:{kind:'external_reference',reference:'Signed copy receipt 223',sha256:'b'.repeat(64)}};
    assert.equal((await f.get(D)).json().currentPresentation.id,p2.id);assert.notEqual(original.evidence.sha256,p.contentSha256);
    for(const fields of [{signerName:'Other person'},{signedDate:'2000-01-01'},{signedDate:'9999-12-31'},{evidence:{...original.evidence,sha256:'missing'}}])
      assert.equal((await f.post(D,{...original,...fields})).statusCode,400);
    assert.equal((await f.post(D,{...original,presentationSha256:p2.sha256})).statusCode,409);
    assert.equal((await f.post(D,original,randomUUID(),'reader')).statusCode,403);assert.equal((await f.get(D,'offsite')).statusCode,404);
    const created=await f.post(D,original);assert.equal(created.statusCode,201,created.body);const observation=created.json().event;
    assert.equal(observation.decisionStatus,'awaiting_verification');assert.equal(observation.customerId,f.job.customerId);
    assert.equal(observation.edition.contentSha256,p.contentSha256);assert.equal(observation.evidence.sha256,original.evidence.sha256);assert.equal(observation.presentation.id,p.id);
    const repeat={...f.presentationCmd,expectedRevision:2,expectedSha256:p2.sha256};
    assert.equal((await f.get(f.P)).json().eligibleEdition,null);assert.equal((await f.post(f.P,repeat)).statusCode,409);
    const undo={action:'return_signature',expectedRevision:1,expectedSha256:observation.sha256,reviewNote:'Identify the retained signed file more precisely.'};
    assert.equal((await f.post(D,undo)).statusCode,403);
    const returned=await f.post(D,undo,randomUUID(),'reviewer');assert.equal(returned.statusCode,201,returned.body);const rejected=returned.json().event;
    assert.equal(rejected.decisionStatus,'pending');assert.equal((await f.get(f.P)).json().eligibleEdition.id,p.editionId);
    const other=await f.post(f.A,{...f.draftInput,title:'Compare remaining source capacity'});assert.equal(other.statusCode,201,other.body);
    const capacity=async()=>((await f.get(f.A+'/'+other.json().event.amendmentId+'/pricing')).json().candidates as {availableCents:string}[]).map(row=>row.availableCents);
    assert.deepEqual(await capacity(),['4000','3000']);
    const changed={...f.price,expectedRevision:f.approved.revision,expectedSha256:f.approved.sha256,items:[
      {code:'FIELD2',label:'Field proposal',kind:'addition',amountCents:'2000',sourceAllocation:{linkId:f.link.id,code:'FIELD',amountCents:'2000'}},
      {code:'FLASH2',label:'Flashing proposal',kind:'addition',amountCents:'2000',sourceAllocation:{linkId:f.link.id,code:'FLASH',amountCents:'2000'}}]};
    const staged=await f.post(f.amendPath+'/pricing',changed);assert.equal(staged.statusCode,201,staged.body);
    assert.deepEqual(await capacity(),['4000','1000']);
    const signedBytes=Buffer.from('%PDF-1.4\nSigned synthetic copy for test\n%%EOF\n');
    const uploaded=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'customer-signed.pdf',mediaType:'application/pdf',bytes:signedBytes},
      {scanner:{name:'test-clean',scan:async()=>'clean' as const}})).result;
    const copy={kind:'job_document',documentId:uploaded.document.id,versionId:uploaded.version.id,sha256:createHash('sha256').update(signedBytes).digest('hex')};
    const corrected={...original,expectedRevision:2,expectedSha256:rejected.sha256,evidence:copy},key=randomUUID();
    const saved=await f.post(D,corrected,key);assert.equal(saved.statusCode,201,saved.body);const clean=saved.json().event;
    const review={action:'verify_signature',expectedRevision:3,expectedSha256:clean.sha256,reviewNote:'Compared the signed customer copy with presentation 1.'};
    assert.equal((await f.post(D,review)).statusCode,403);
    const races=await Promise.all([f.post(D,review,randomUUID(),'reviewer'),f.post(D,review,randomUUID(),'reviewer')]);
    assert.deepEqual(races.map(r=>r.statusCode).sort(),[201,409]);const signed=races.find(r=>r.statusCode===201)!.json().event;
    assert.equal(signed.decisionStatus,'signed');assert.equal(signed.financialEffect,'none');assert.deepEqual(signed.evidence,copy);
    assert.deepEqual([signed.signedDate,signed.recordedBy,signed.actor,signed.presentation,signed.edition],[p.presentedDate,f.writer.subject,f.reviewer.subject,observation.presentation,observation.edition]);
    assert.equal((await f.post(D,{...corrected,expectedRevision:4,expectedSha256:signed.sha256})).statusCode,409);
    assert.deepEqual((await f.post(D,corrected,key)).json().event,clean);
    assert.equal((await f.post(f.P,repeat)).statusCode,409);assert.equal((await f.get(f.P)).json().eligibleEdition,null);
    assert.deepEqual(await capacity(),['4000','3000']);assert.equal((await f.get(f.amendPath+'/pricing')).json().editable,false);
    const newer=await f.post(f.amendPath+'/pricing',{...f.price,expectedRevision:staged.json().event.revision,expectedSha256:staged.json().event.sha256});
    assert.equal(newer.statusCode,409,newer.body);assert.deepEqual((await f.get(D)).json().latest,signed);
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).amendmentDecisions?.map(v=>v.event),[observation,rejected,clean,signed]);
  }finally{await f.close();}
});
