import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {claimPendingPriceChanges} from '../src/wip/claim-pending-price-changes.js';
import {presentedAmendmentFixture} from './helpers/presented-amendment.js';

test('an open supplement and an unsigned price proposal retain separate evidence under one economic identity',async()=>{
  const f=await presentedAmendmentFixture();
  try{
    const list=(cutoff=f.day,now=f.writer)=>withScope(f.db.pool,now,c=>claimPendingPriceChanges(c,now,f.job,cutoff),true);
    const yesterday=new Date(Date.parse(f.day+'T12:00:00Z')-86400000).toISOString().slice(0,10);
    assert.deepEqual((await list(yesterday)).items,[]);
    const items=(await list()).items;
    const supp=items.find(e=>e.sourceKind==='pending_supplement')!,unsigned=items.find(e=>e.sourceKind==='unsigned_customer_change')!;
    assert.equal(supp.amountCents,'21000');assert.equal(unsigned.amountCents,'8000');assert.equal(supp.economicKey,unsigned.economicKey);
    const get=(path:string,actor='writer')=>f.app.inject({url:path,headers:{authorization:actor}});
    const supplementEvidence=await get(supp.apiPath);assert.equal(supplementEvidence.statusCode,200,supplementEvidence.body);
    assert.match(supplementEvidence.json().evidence.versionSha256,/^[a-f0-9]{64}$/);
    assert.equal(supplementEvidence.json().evidence.requestedCents,'21000');
    assert.equal((await get(unsigned.apiPath)).json().evidence.amendmentSha256,f.approved.sha256);
    const draft=await f.post(f.A,{...f.draftInput,title:'Unpriced roof change'});assert.equal(draft.statusCode,201,draft.body);
    assert.equal((await list()).items.find(i=>i.id===draft.json().event.amendmentId)!.amountCents,null);
    const p=f.presentation,D=f.amendPath+'/customer-decisions';
    const observed=await f.post(D,{action:'counteroffer',expectedRevision:0,expectedSha256:null,presentationRevision:p.revision,presentationSha256:p.sha256,
      contentSha256:p.contentSha256,respondentName:p.intendedSigner,responseDate:f.day,sourceReference:'Customer call',counterTerms:'Reduce the scope',proposedNetCents:null});
    assert.equal(observed.statusCode,201,observed.body);
    const unresolved=(await list()).items.find(v=>v.id===unsigned.id)!;
    assert.deepEqual([unresolved.status,unresolved.amountCents,unresolved.decisionRevision],['counteroffer_pending',null,1]);
    const rejected=await f.post(D,{action:'decline',expectedRevision:1,expectedSha256:observed.json().event.sha256,presentationRevision:p.revision,
      presentationSha256:p.sha256,contentSha256:p.contentSha256,respondentName:p.intendedSigner,responseDate:f.day,sourceReference:'Written decline'});
    assert.equal(rejected.statusCode,201,rejected.body);assert.ok(!(await list()).items.some(v=>v.id===unsigned.id));
    assert.deepEqual((await get(unresolved.apiPath)).json().source,unresolved);
    const approval=await f.review(f.edition,'approve'),submitted=await f.postPackage('/package-submissions',{...f.submission(f.edition,approval),submittedDate:f.day});
    assert.equal(submitted.statusCode,201,submitted.body);const filed=submitted.json().event;
    const determined=await f.postPackage('/package-submissions/'+filed.id+'/determinations',{expectedRevision:0,expectedSha256:null,submissionSha256:filed.sha256,
      decision:'full_approval',approvedCents:'21000',determinationDate:f.day,sourceReference:'Carrier reference',reason:'Claim amount verified',replacementReason:null});
    assert.equal(determined.statusCode,201,determined.body);assert.ok(!(await list()).items.some(v=>v.id===supp.id));
    assert.deepEqual((await get(supp.apiPath)).json().source,supp);
    await f.revise('A new open field scope');assert.ok((await list()).items.some(v=>v.id===supp.id&&v.revision===2));
    assert.equal((await get(unsigned.apiPath,'offsite')).statusCode,404);
    assert.equal((await get(unsigned.apiPath.replace(f.job.id,randomUUID()))).statusCode,404);
    assert.equal((await get(unsigned.apiPath.replace(unsigned.sha256,'f'.repeat(64)))).statusCode,404);
    assert.deepEqual(await list(f.day,{...f.writer,grants:f.writer.grants.filter(g=>g!=='claims:read')}),{scope:'restricted',items:[]});
  }finally{await f.close();}
});
