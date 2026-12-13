import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {uploadDocument} from '../src/documents/service.js';
import {signedAmendmentFixture} from './helpers/signed-amendment.js';

const head=(v:Record<string,any>|null)=>({expectedRevision:v?.revision??0,expectedSha256:v?.sha256??null});
test('a second reviewer verifies the dated signed change, releases precisely its predecessor and traces both signed files through rescission',async()=>{
  const f=await signedAmendmentFixture();
  try{
    const {T,originalAuthority:o}=f;
    assert.equal(o.netChangeCents,'8000');assert.equal(o.originalDecision.sha256,f.signed.sha256);assert.equal(o.originalEdition.contentSha256,f.presentation.contentSha256);
    const other=(await f.post(f.A,{...f.draftInput,title:'Additional roof change'})).json().event;
    const capacity=async()=>((await f.get(f.A+'/'+other.amendmentId+'/pricing')).json().candidates as {availableCents:string}[]).map(v=>v.availableCents);
    assert.deepEqual(await capacity(),['4000','3000']);
    const uploaded=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'signed-later.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nLater signed instrument\n%%EOF\n')},{scanner:{name:'test-clean',scan:async()=>'clean' as const}})).result;
    const copy={kind:'job_document',documentId:uploaded.document.id,versionId:uploaded.version.id,sha256:uploaded.version.sha256};
    const allocation={linkId:f.link.id,code:'FLASH',amountCents:'2000'};
    const record={action:'record',...head(null),priorAuthoritySha256:o.sha256,changeType:'replacement',reason:'Credit for the removed field work and revised flashing.',
      signedDate:o.signedDate,effectiveDate:o.effectiveDate,signerName:'Customer representative B',evidence:copy,netChangeCents:'-4500',sourceAllocations:[allocation]};
    for(const change of [{signedDate:'1990-01-01'},{effectiveDate:'1990-01-01'},{netChangeCents:'-0'},{sourceAllocations:[allocation,allocation]},
      {changeType:'rescission'},{reason:' '},{signedDate:'9999-01-01'},{sourceAllocations:[{...allocation,code:'MISSING'}]}])
      assert.equal((await f.post(T,{...record,...change})).statusCode,400);
    for(const change of [{evidence:o.evidence},{priorAuthoritySha256:'f'.repeat(64)},{evidence:{...copy,versionId:randomUUID()}},
      {sourceAllocations:[{...allocation,amountCents:'3001'}]}])assert.equal((await f.post(T,{...record,...change})).statusCode,409);
    assert.equal((await f.get(T,'offsite')).statusCode,404);assert.equal((await f.post(T,record,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),race=await Promise.all([f.post(T,record,key),f.post(T,record,key)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,201]);
    const staged=race[0]!.json().event;assert.equal(staged.deltaCents,'-12500');assert.deepEqual(staged.priorAuthority,o);assert.deepEqual(staged.evidence,copy);
    const pending=(await f.get(T)).json();assert.deepEqual(pending.effectiveAuthority,o);assert.deepEqual(pending.pending,staged);assert.deepEqual(await capacity(),['4000','1000']);
    const review={action:'verify',...head(staged),reviewNote:'Examined the signed deduction and its flashing allocation.'};
    assert.equal((await f.post(T,review)).statusCode,403);
    const records=await Promise.all([f.post(T,review,randomUUID(),'reviewer'),f.post(T,review,randomUUID(),'reviewer')]);assert.deepEqual(records.map(r=>r.statusCode).sort(),[201,409]);
    const verified=records.find(r=>r.statusCode===201)!.json().event,report=(await f.get(T)).json(),replacement=report.effectiveAuthority;
    assert.deepEqual(report.latestAuthority,replacement);assert.equal(replacement.kind,'replacement');assert.equal(replacement.netChangeCents,'-4500');
    assert.equal(replacement.verifiedAt,verified.createdAt);assert.equal(replacement.sha256,verified.sha256);assert.deepEqual(await capacity(),['9000','1000']);
    const rescind={...record,...head(verified),priorAuthoritySha256:replacement.sha256,changeType:'rescission',netChangeCents:'0',sourceAllocations:[],
      evidence:{kind:'external_reference',reference:'Later signed rescission 541',sha256:'e'.repeat(64)}};
    const stagedRescission=await f.post(T,rescind);assert.equal(stagedRescission.statusCode,201,stagedRescission.body);const proposal=stagedRescission.json().event;
    assert.equal(proposal.deltaCents,'4500');assert.equal((await f.get(T)).json().effectiveAuthority.sha256,replacement.sha256);
    const result=await f.post(T,{action:'verify',...head(proposal),reviewNote:'Confirmed customer rescinded the signed deduction.'},randomUUID(),'reviewer');
    assert.equal(result.statusCode,201,result.body);const receipt=result.json().event;
    const terminal=(await f.get(T)).json();assert.equal(terminal.effectiveAuthority.kind,'rescission');assert.equal(terminal.effectiveAuthority.netChangeCents,'0');
    assert.deepEqual(terminal.originalAuthority,o);assert.deepEqual(terminal.items,[receipt,proposal,verified,staged]);assert.deepEqual(await capacity(),['9000','3000']);
    assert.deepEqual((await f.post(T,record,key)).json().event,staged);assert.deepEqual((await f.get(f.D)).json().latest,f.signed);
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).amendmentInstruments?.map(r=>r.event),[staged,verified,proposal,receipt]);
  }finally{await f.close();}
});

test('a returned observation releases its own hold and a verified future replacement preserves today’s amount and source capacity',async()=>{
  const f=await signedAmendmentFixture();
  try{
    const {T,originalAuthority:o}=f,other=(await f.post(f.A,{...f.draftInput,title:'Reservation on later work'})).json().event;
    const balance=async()=>(await f.get(f.A+'/'+other.amendmentId+'/pricing')).json().candidates[0].availableCents;
    const record={action:'record',...head(null),priorAuthoritySha256:o.sha256,changeType:'replacement',reason:'Roofing scope changes at a future date.',
      signedDate:o.signedDate,effectiveDate:'9998-12-01',signerName:o.signerName,evidence:{kind:'external_reference',reference:'Signed future agreement',sha256:'d'.repeat(64)},
      netChangeCents:'12500',sourceAllocations:[{linkId:f.link.id,code:'FIELD',amountCents:'6500'}]};
    const one=await f.post(T,record);assert.equal(one.statusCode,201,one.body);assert.equal(await balance(),'2500');
    const returned=await f.post(T,{action:'return',...head(one.json().event),reviewNote:'Correct the signed file reference.'},randomUUID(),'reviewer');
    assert.equal(returned.statusCode,201,returned.body);assert.equal(await balance(),'4000');assert.deepEqual((await f.get(T)).json().effectiveAuthority,o);
    const corrected=await f.post(T,{...record,...head(returned.json().event),evidence:{...record.evidence,reference:'Verified cabinet reference for future agreement.'}});
    assert.equal(corrected.statusCode,201,corrected.body);
    const accepted=await f.post(T,{action:'verify',...head(corrected.json().event),reviewNote:'Checked the future effective date.'},randomUUID(),'reviewer');
    assert.equal(accepted.statusCode,201,accepted.body);const r=(await f.get(T)).json();
    assert.deepEqual(r.effectiveAuthority,o);assert.equal(r.latestAuthority.netChangeCents,'12500');assert.equal(r.latestAuthority.effectiveDate,'9998-12-01');
    assert.equal(r.latestAuthority.verifiedAt,accepted.json().event.createdAt);assert.equal(await balance(),'2500');
    assert.deepEqual((await f.get(T+'?beforeRevision=3')).json().items.map((v:Record<string,any>)=>v.status),['returned','recorded']);
    assert.equal((await f.post(T,{...record,...head(accepted.json().event),priorAuthoritySha256:r.latestAuthority.sha256,effectiveDate:o.effectiveDate})).statusCode,400);
  }finally{await f.close();}
});
