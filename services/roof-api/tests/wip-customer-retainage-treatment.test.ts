import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {billingWorkpaperFixture,billingLine} from './helpers/wip-billing-reconciliation.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
function treatment(s:V,patch:V={}){
  return {action:'record_retainage_treatment',expectedRevision:s.revision,expectedSha256:s.sha256,billingRevision:s.billing.revision,billingSha256:s.billing.sha256,baseRevision:s.base.revision,
    baseSha256:s.base.sha256,treatment:'included_in_gross',locator:'Article 7.2, signed general conditions',wording:'Ten percent of earned progress is held until final acceptance.',
    certificate:null,reason:s.revision?'Checked the updated certificate and the retained term.':null,...patch};
}
const certificate={date:'2025-10-20',reference:'Certificate 05',heldCents:'300000',evidence:{kind:'external_reference',reference:'Architect signed certificate archive',sha256:'4'.repeat(64)}};
test('same signed contract and gross billing cutoff expose the included hold once, even with a different cumulative certificate, a silent clause, or terms forbidding the entry',async()=>{
  const f=await billingWorkpaperFixture();try{
    const T=f.billingPath+'/retainage',state=async()=>(await f.get(T)).json();assert.equal((await state()).canSave,false);
    await f.recordBill(billingLine({grossCents:'3500000',retainedCents:'350000',taxCents:'200'}));const b=wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));
    const s=await state();assert.equal(s.canSave,true);assert.equal(s.base.sha256,f.signed.sha256);assert.equal(s.billing.sha256,b.sha256);
    const cmd=treatment(s,{certificate}),k=randomUUID(),e=wipSaved(await f.post(T,cmd,k));
    assert.deepEqual(e.amounts,{grossBilledCents:'3500000',retainedIncludedCents:'350000',billedExcludingRetainageCents:'3150000',retainageAddedCents:'0',certificateDifferenceCents:'50000'});
    assert.deepEqual(e.exceptions,['certificate_difference']);assert.equal(e.certificate.evidence.sha256,certificate.evidence.sha256);assert.deepEqual((await f.post(T,cmd,k)).json().event,e);
    const a=await state();assert.equal(a.sourceCurrent,true);assert.equal((await f.post(T,treatment(a,{certificate}))).statusCode,409);
    assert.equal((await f.post(T,treatment(a,{certificate:{...certificate,date:'2025-11-01'}}))).statusCode,400);
    const parallel=await Promise.all([f.post(T,treatment(a,{treatment:'no_retainage'})),f.post(T,treatment(a,{treatment:'no_retainage'}))]);
    assert.deepEqual(parallel.map(r=>r.statusCode).sort(),[201,409]);assert.deepEqual((await state()).latest.exceptions,['contract_disallows_hold']);
    const silent=wipSaved(await f.post(T,treatment(await state(),{treatment:'not_stated',wording:'Reviewed the executed contract, including Exhibit B; no hold clause was stated.'})));
    assert.deepEqual(silent.exceptions,['contract_silent']);assert.equal(silent.amounts.grossBilledCents,e.amounts.grossBilledCents);assert.equal(silent.amounts.certificateDifferenceCents,null);
    assert.deepEqual((await f.get(T+'/revisions/1')).json().event,e);assert.equal((await financeManifest(f.db.pool,f.writer)).wipCustomerRetainageTreatmentEvents?.length,3);
  }finally{await f.close();}
});
test('a newly verified billing correction requires a newly reconciled edition; historical private certificate and source are retained with current branch and document grants',async()=>{
  const f=await billingWorkpaperFixture();try{
    const T=f.billingPath+'/retainage',state=async(who='writer')=>(await f.get(T,who)).json();
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'retention-certificate.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nSigned private certificate\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const evidence={kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256};
    await f.recordBill(billingLine());wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));
    const cmd=treatment(await state(),{certificate:{...certificate,evidence}});assert.equal((await f.post(T,cmd,randomUUID(),'restricted')).statusCode,403);
    const original=wipSaved(await f.post(T,cmd));assert.equal((await state('restricted')).latestRestricted,true);assert.equal((await state('restricted')).latest,null);
    assert.equal((await f.get(T+'/revisions/1','restricted')).statusCode,403);assert.equal((await financeManifest(f.db.pool,f.restricted)).wipCustomerRetainageTreatmentEvents?.[0]?.restricted,true);
    await f.recordBill(billingLine({kind:'credit',documentKey:'CR-901',grossCents:'-300000',retainedCents:'-30000'}));const stale=await state();assert.equal(stale.sourceCurrent,false);assert.equal(stale.canSave,false);
    assert.equal((await f.post(T,treatment(stale))).statusCode,409);
    const newBill=wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState()))),updated=wipSaved(await f.post(T,treatment(await state())));
    assert.equal(updated.billing.sha256,newBill.sha256);assert.equal(updated.amounts.grossBilledCents,'3500000');assert.equal(updated.amounts.retainedIncludedCents,'350000');
    assert.deepEqual((await f.get(T+'/revisions/1')).json().event,original);assert.equal((await state('restricted')).latest.sha256,updated.sha256);
  }finally{await f.close();}
});
