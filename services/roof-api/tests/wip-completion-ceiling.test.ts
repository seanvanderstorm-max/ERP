import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {measurementFixture} from './helpers/wip-measurement.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
const cmd=(s:V,day:string,decision='apply_contract_ceiling')=>({action:'decide_ceiling',expectedRevision:s.revision,expectedSha256:s.sha256,candidateSha256:s.candidate.sha256,
  decision,decisionDate:day,reason:'The controller reviewed the overage and the signed contract limit.',evidence:{kind:'external_reference',reference:'Controller ceiling workpaper',sha256:'b'.repeat(64)}});
test('160 percent raw cost progress exposes a $12,000 cost overrun and $60,000 excess estimated earning; an independent sourced decision caps the approved amount once',async()=>{
  const f=await measurementFixture();try{
    const C=f.M+'/completion-ceiling',state=async(who='writer')=>(await f.get(C,who)).json();
    await f.make('4800000');const initial=await f.accept(wipSaved(await f.post(f.M,f.prepareMeasurement(await f.measurement()))));assert.equal((await state()).candidateState,'within_ceiling');
    const over=await f.make('-1200000'),s=await state('reviewer'),d=s.candidate;assert.equal(d.rawProgressBasisPoints,'16000');assert.equal(d.excessActualCents,'1200000');assert.equal(d.rawEarnedCents,'16000000');assert.equal(d.excessEarnedCents,'6000000');
    assert.equal(s.canDecide,true);assert.equal((await state()).canDecide,false);assert.equal((await f.post(C,cmd(s,f.cutoff))).statusCode,409);
    const input=cmd(s,f.cutoff),key=randomUUID(),a=wipSaved(await f.post(C,input,key,'reviewer')),m=await f.measurement();assert.equal(m.canPrepare,true);assert.equal(m.candidate.ceiling.sha256,a.sha256);
    assert.equal(m.candidate.earnedCents,'10000000');assert.equal(m.candidate.adjustmentCents,'6000000');assert.equal(m.candidate.rawEarnedCents,'16000000');
    assert.equal(m.candidate.exceptions.find((r:V)=>r.code==='completion_ceiling_applied').severity,'review');
    const proposed=wipSaved(await f.post(f.M,f.prepareMeasurement(m))),accepted=await f.accept(proposed);assert.equal(accepted.data.prior.sha256,initial.sha256);
    assert.equal(accepted.data.position.forecast.sha256,over.sha256);assert.equal(accepted.data.ceiling.sha256,a.sha256);
    const returned=wipSaved(await f.post(C,{...cmd(await state('reviewer'),f.cutoff,'revise_forecast'),reason:'New contractor information requires a revised cost projection.'},randomUUID(),'reviewer'));
    const pending=await f.measurement();assert.equal(pending.canPrepare,false);assert.equal(pending.candidate.ceiling.sha256,returned.sha256);assert.equal(pending.candidate.earnedCents,null);
    assert.deepEqual((await f.get(f.M+'/revisions/'+accepted.revision)).json().event,accepted);assert.deepEqual((await f.post(C,input,key,'reviewer')).json().event,a);
    await f.make('-1000000');const fresh=await state('reviewer');assert.equal(fresh.current,null);assert.notEqual(fresh.candidate.sha256,d.sha256);assert.equal((await f.measurement()).candidate.ceiling,undefined);
    assert.equal((await f.post(C,{...cmd(fresh,f.cutoff),candidateSha256:d.sha256},randomUUID(),'reviewer')).statusCode,409);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.deepEqual(manifest.wipCeilingReviewEvents?.map((r:V)=>r.event.sha256),[a.sha256,returned.sha256]);
  }finally{await f.close();}
});
test('a controller decision based on a protected file restricts downstream measurement evidence, and it cannot transfer to a corrected forecast',async()=>{
  const f=await measurementFixture();try{
    const C=f.M+'/completion-ceiling';await f.make('-1500000');const s=(await f.get(C,'reviewer')).json();
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'ceiling.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nSigned cost ceiling\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const a=wipSaved(await f.post(C,{...cmd(s,f.cutoff),evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}},randomUUID(),'reviewer'));
    assert.equal((await f.get(C,'restricted')).json().candidateState,'restricted');assert.equal((await f.measurement('restricted')).candidateState,'restricted');
    const p=wipSaved(await f.post(f.M,f.prepareMeasurement(await f.measurement())));assert.equal((await f.get(f.M+'/revisions/'+p.revision,'restricted')).json().event,null);
    await f.make('2000000');assert.equal((await f.measurement('reviewer')).canAccept,false);assert.equal((await f.post(f.M,f.measureDecision(await f.measurement('reviewer'),p),randomUUID(),'reviewer')).statusCode,409);
    assert.deepEqual((await f.get(C+'/revisions/1')).json().event,a);assert.equal((await f.get(C+'/revisions/1','restricted')).json().event,null);
  }finally{await f.close();}
});
