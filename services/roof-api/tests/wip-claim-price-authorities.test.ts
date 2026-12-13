import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import type {V} from '../src/claims/amendment-base.js';
import {withScope} from '../src/db/scope.js';
import {uploadDocument} from '../src/documents/service.js';
import {createApp} from '../src/http/app.js';
import {claimPriceAuthorities,historicalClaimPriceAuthority,historicalClaimPriceProof} from '../src/wip/claim-price-authorities.js';
import {signedAmendmentFixture} from './helpers/signed-amendment.js';

const accepted=(r:{statusCode:number;body:string;json:()=>V})=>{assert.equal(r.statusCode,201,r.body);return r.json().event as V;};
const offset=(date:string,n:number)=>new Date(Date.parse(date+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
test('a signed addition and a later signed deduction supply one controlling change at each cutoff and independently reopen each original edition',async()=>{
  const f=await signedAmendmentFixture();
  try{
    const o=f.originalAuthority,originalDay=o.effectiveDate,later=offset(originalDay,1);
    const list=(cutoff:string,now=f.writer)=>withScope(f.db.pool,now,c=>claimPriceAuthorities(c,now,f.job,cutoff),true);
    assert.deepEqual((await list(offset(originalDay,-1))).items,[]);
    const [first]=(await list(originalDay)).items;assert.ok(first);
    assert.deepEqual([first.sha256,first.amountCents,first.instrumentSha256,first.baseSha256],[o.sha256,'8000',o.evidence.sha256,f.base.sha256]);
    const other=accepted(await f.post(f.A,{...f.draftInput,title:'Pending additional work'}));assert.ok(other.amendmentId);
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'signed-credit.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nSigned commercial credit\n%%EOF')},{scanner:{name:'synthetic-clean',scan:async()=>'clean' as const}})).result;
    const evidence={kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256};
    const proposed=accepted(await f.post(f.T,{action:'record',expectedRevision:0,expectedSha256:null,priorAuthoritySha256:o.sha256,
      changeType:'replacement',signerName:'Customer representative',signedDate:originalDay,effectiveDate:later,reason:'Signed scope reduction',
      evidence,netChangeCents:'-4500',sourceAllocations:[]}));
    assert.deepEqual((await list(later)).items,[first]);
    const approved=accepted(await f.post(f.T,{action:'verify',expectedRevision:proposed.revision,expectedSha256:proposed.sha256,
      reviewNote:'Independently checked the signed deduction'},randomUUID(),'reviewer'));
    const [replacement]=(await list(later)).items;assert.ok(replacement);
    assert.deepEqual([replacement.id,replacement.changeId,replacement.amountCents,replacement.effectiveDate],[approved.id,first.changeId,'-4500',later]);
    assert.equal(replacement.originalInstrumentSha256,first.instrumentSha256);assert.deepEqual(replacement.priorInstrumentSha256s,[first.instrumentSha256]);
    assert.deepEqual((await list(originalDay)).items,[first]);
    assert.deepEqual(await withScope(f.db.pool,f.writer,c=>historicalClaimPriceAuthority(c,f.job,first),true),first);
    assert.deepEqual(await withScope(f.db.pool,f.writer,c=>historicalClaimPriceProof(c,f.job,first),true),{source:first,privateProof:false});
    assert.deepEqual(await withScope(f.db.pool,f.writer,c=>historicalClaimPriceProof(c,f.job,replacement),true),{source:replacement,privateProof:true});
    const exact=await f.app.inject({url:replacement.apiPath,headers:{authorization:'writer'}});
    assert.equal(exact.statusCode,200,exact.body);assert.deepEqual(exact.json().authority.evidence,evidence);
    assert.deepEqual(exact.json().history.map((v:V)=>v.amountCents),['8000','-4500']);
    assert.equal((await f.app.inject({url:first.apiPath,headers:{authorization:'writer'}})).json().history.length,1);
    const noDocs={...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')},noClaims={...f.writer,grants:f.writer.grants.filter(g=>g!=='claims:read')};
    assert.deepEqual(await list(later,noDocs),{scope:'restricted',items:[]});assert.deepEqual(await list(later,noClaims),{scope:'restricted',items:[]});
    const limited=createApp({pool:f.db.pool,authenticate:async()=>noDocs});
    try{assert.equal((await limited.inject({url:replacement.apiPath,headers:{authorization:'reader'}})).statusCode,403);}
    finally{await limited.close();}
    const wrong=await f.app.inject({url:first.apiPath.replace(f.job.id,randomUUID()),headers:{authorization:'writer'}});assert.equal(wrong.statusCode,404);
  }finally{await f.close();}
});
