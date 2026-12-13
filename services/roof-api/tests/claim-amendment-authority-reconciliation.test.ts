import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {linkedPackageFixture} from './helpers/linked-package.js';
import {signedAmendmentFixture} from './helpers/signed-amendment.js';

const route='/customer-amendments/authority-reconciliation';
type Source=Awaited<ReturnType<typeof linkedPackageFixture>>;
async function carrier(f:Source,edition:Awaited<ReturnType<Source['prepare']>>,amount:string){
  const review=await f.review(edition,'approve'),submitted=await f.postPackage('/package-submissions',f.submission(edition,review));
  assert.equal(submitted.statusCode,201,submitted.body);const s=submitted.json().event,path='/package-submissions/'+s.id+'/determinations';
  const saved=await f.postPackage(path,{expectedRevision:0,expectedSha256:null,submissionSha256:s.sha256,decision:'partial_approval',approvedCents:amount,
    determinationDate:s.submittedDate,sourceReference:'Carrier letter '+edition.revision,reason:'Approved a portion of the submitted request.',replacementReason:null});
  assert.equal(saved.statusCode,201,saved.body);return {s,path,d:saved.json().event};
}
test('separates working quotes, distinct source-level carrier approvals, effective signed value and evidenced same-line overlap',async()=>{
  const f=await signedAmendmentFixture();
  try{
    const other=(await f.post(f.A,{...f.draftInput,title:'Additional uncertain work'})).json().event;
    const priced=await f.post(f.A+'/'+other.amendmentId+'/pricing',{expectedRevision:other.revision,expectedSha256:other.sha256,note:'Quote only.',
      items:[{code:'COATING',kind:'addition',label:'Coating',amountCents:'1500',sourceAllocation:{linkId:f.link.id,code:'FIELD',amountCents:'1000'}}]});
    assert.equal(priced.statusCode,201,priced.body);
    const before=await f.get(route);assert.equal(before.statusCode,200,before.body);assert.equal(before.json().carrierSources[0].matchedCarrierApprovalCents,null);
    assert.deepEqual(before.json().totals,{proposedCents:'9500',customerSignedCents:'8000',carrierApprovedCents:'0'});
    assert.equal((await f.get(route,'reader')).statusCode,403);assert.equal((await f.get(route,'offsite')).statusCode,404);
    const {d,path}=await carrier(f,f.edition,'7500'),initial=(await f.get(route)).json();
    assert.equal(initial.carrierSources.length,1);const source=initial.carrierSources[0];assert.deepEqual(source.amendmentIds.sort(),[f.amendment.amendmentId,other.amendmentId].sort());
    assert.equal(source.lineBreakdownStatus,'unitemized');assert.equal(source.customerSignedAllocationCents,'5000');assert.equal(source.unmatchedCarrierApprovalCents,'7500');
    const row=(code:string|null,approvedCents:string,deniedCents:string,unresolvedCents:string)=>({linkId:code?f.link.id:null,code,approvedCents,deniedCents,unresolvedCents});
    const allocated=await f.postPackage(path+'/line-allocations',{determinationRevision:d.revision,determinationSha256:d.sha256,expectedRevision:0,expectedSha256:null,
      note:'Carrier provided a written line breakdown.',lines:[row('FIELD','6000','1000','2000'),row('FLASH','1500','1000','500'),row(null,'0','6000','3000')]});
    assert.equal(allocated.statusCode,201,allocated.body);const report=(await f.get(route)).json();
    assert.deepEqual(report.totals,{proposedCents:'9500',carrierApprovedCents:'7500',customerSignedCents:'8000'});
    assert.deepEqual(report.handoff,{billingAuthorizedChangeCents:'8000',wipAuthorizedChangeCents:'8000',carrierApprovedOutsideSignedBasisCents:'2500',financialEffect:'none'});
    assert.equal(report.carrierSources[0].matchedCarrierApprovalCents,'5000');assert.equal(report.carrierSources[0].lineBreakdown.sha256,allocated.json().event.sha256);
    const {sha256,...body}=report;assert.equal(proposalHash(body),sha256);assert.equal((await f.get(route)).json().sha256,sha256);
    const signed=report.amendments.find((v:{amendmentId:string})=>v.amendmentId===f.amendment.amendmentId);
    assert.equal(signed.proposed.sha256,f.priced.sha256);assert.equal(signed.effectiveAuthority.originalDecision.sha256,f.signed.sha256);
    const proposal=await f.post(f.T,{action:'record',expectedRevision:0,expectedSha256:null,priorAuthoritySha256:f.originalAuthority.sha256,changeType:'rescission',
      signerName:'Customer representative',signedDate:f.originalAuthority.signedDate,effectiveDate:f.originalAuthority.effectiveDate,
      reason:'Rescind this amendment.',netChangeCents:'0',sourceAllocations:[],evidence:{kind:'external_reference',reference:'Signed cancellation letter',sha256:'d'.repeat(64)}});
    assert.equal(proposal.statusCode,201,proposal.body);assert.equal((await f.get(route)).json().handoff.billingAuthorizedChangeCents,'8000');
    const confirmed=await f.post(f.T,{action:'verify',expectedRevision:1,expectedSha256:proposal.json().event.sha256,reviewNote:'Checked original and rescission.'},randomUUID(),'reviewer');
    assert.equal(confirmed.statusCode,201,confirmed.body);const changed=(await f.get(route)).json();assert.equal(changed.handoff.billingAuthorizedChangeCents,'0');
    assert.equal(changed.handoff.carrierApprovedOutsideSignedBasisCents,'7500');assert.equal(changed.carrierSources[0].matchedCarrierApprovalCents,'0');assert.notEqual(changed.sha256,sha256);
  }finally{await f.close();}
});
test('a carrier-only claim handoff retains historical carrier decisions but counts the latest determined edition once in both authorized preview and download',async()=>{
  const f=await linkedPackageFixture({collections:true,collectionExport:true});
  try{
    const one=await f.prepare(),first=await carrier(f,one,'7500'),preview=await f.get('/handoff');
    assert.equal(preview.statusCode,200,preview.body);const summary=preview.json().report.authorityReconciliation;
    assert.deepEqual(summary.amendments,[]);assert.deepEqual(summary.carrierSources[0].amendmentIds,[]);assert.equal(summary.carrierSources[0].determination.sha256,first.d.sha256);
    assert.equal(summary.totals.customerSignedCents,'0');assert.equal(summary.handoff.carrierApprovedOutsideSignedBasisCents,'7500');
    assert.deepEqual(summary,(await f.get(route)).json());const limited=(await f.get('/handoff','reader')).json();assert.equal(limited.report.authorityReconciliation,undefined);
    const delegated=await f.post('/handoff/export',{expectedSha256:limited.snapshotSha256});assert.equal(delegated.statusCode,200,delegated.body);
    assert.deepEqual(delegated.json().report,limited.report);assert.equal(delegated.json().report.authorityReconciliation,undefined);
    const limitedExporter=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='contracts:export')})});
    try{
      const send=(checksum:string)=>limitedExporter.inject({method:'POST',url:f.url+'/handoff/export',headers:{authorization:'operator'},payload:{expectedSha256:checksum}});
      assert.equal((await send(preview.json().snapshotSha256)).statusCode,409);const restrictedExport=await send(limited.snapshotSha256);
      assert.equal(restrictedExport.statusCode,200,restrictedExport.body);assert.deepEqual(restrictedExport.json().report,limited.report);
    }finally{await limitedExporter.close();}
    const exported=await f.post('/handoff/export',{expectedSha256:preview.json().snapshotSha256});assert.equal(exported.statusCode,200,exported.body);
    assert.deepEqual(exported.json().report.authorityReconciliation,summary);
    await f.revise('Changed and resubmitted edition for the same request.');const two=await f.prepare(),second=await carrier(f,two,'3500');
    assert.equal((await f.post('/handoff/export',{expectedSha256:preview.json().snapshotSha256})).statusCode,409);
    assert.equal((await f.post('/handoff/export',{expectedSha256:limited.snapshotSha256})).statusCode,409);
    const report=(await f.get(route)).json();assert.deepEqual(report.carrierSources.map((v:Record<string,any>)=>[v.determination.id,v.includedInTotals]),[[first.d.id,false],[second.d.id,true]]);
    assert.deepEqual(report.totals,{proposedCents:'0',carrierApprovedCents:'3500',customerSignedCents:'0'});assert.equal(report.handoff.carrierApprovedOutsideSignedBasisCents,'3500');
    assert.equal((await f.get('/handoff','reader')).json().report.authorityReconciliation,undefined);
  }finally{await f.close();}
});
