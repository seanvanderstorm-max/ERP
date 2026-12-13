import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {billingLine} from './helpers/wip-billing-reconciliation.js';
import {controlDecision,externalControlFixture,recordControl} from './helpers/wip-external-control.js';
import {wipSaved} from './helpers/wip-workpaper.js';
test('observed job-level external USD controls retain their original date, cents and sign, normalize an overbilling-positive book report and independently identify a $15.37 difference',async()=>{
  const f=await externalControlFixture();try{
    const s=await f.control();assert.equal(s.positionCents,'-300000');assert.equal(s.position.sha256,f.acceptedPosition.sha256);
    for(const patch of [{throughDate:'2025-10-30'},{currency:'CAD'},{reportDate:'2025-10-15'},{reportDate:'2099-12-31'},{externalCents:'-0'},{externalCents:'3000.01'}])
      assert.equal((await f.post(f.C,recordControl(s,patch))).statusCode,400);
    const a=await f.prepareControl();assert.deepEqual(a.amounts,{roofUsPositionCents:'-300000',normalizedExternalCents:'-301537',differenceCents:'1537'});
    assert.equal(a.control.externalCents,'301537');const cmd=controlDecision(await f.control(),a),k=randomUUID();
    assert.equal((await f.post(f.C,cmd)).statusCode,409);const v=wipSaved(await f.post(f.C,cmd,k,'reviewer'));assert.deepEqual((await f.post(f.C,cmd,k,'reviewer')).json().event,v);
    assert.equal((await f.post(f.C,recordControl(await f.control()))).statusCode,409);const zero=await f.reviewControl(await f.prepareControl({signConvention:'underbilling_positive',externalCents:'-300000',sourceSystem:'Sage 50 US',reportReference:'Reviewed revised source'}));
    assert.equal(zero.amounts.differenceCents,'0');assert.equal((await f.control()).accepted.sha256,zero.sha256);
    assert.deepEqual((await f.get(f.C+'/revisions/2')).json().event,v);assert.deepEqual((await f.get(f.P+'/revisions/2')).json().event,f.acceptedPosition);
    assert.equal((await financeManifest(f.db.pool,f.writer)).wipExternalControlEvents?.length,4);
  }finally{await f.close();}
});
test('a newly accepted position invalidates a pending control comparison for approval but preserves the originally compared figure, reason and private source for authorised historical read',async()=>{
  const f=await externalControlFixture();try{
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'control.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nActual books WIP\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const evidence={kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256},p=await f.prepareControl({evidence});
    assert.equal((await f.control('restricted')).latest,null);assert.equal((await f.get(f.C+'/revisions/1','restricted')).json().restricted,true);
    await f.recordBill(billingLine({kind:'credit',documentKey:'CR-C',grossCents:'-100000',retainedCents:'-10000'}));wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));
    const next=await f.decidePosition(await f.preparePosition());assert.equal(next.candidate.amounts.positionCents,'-200000');
    const st=await f.control('reviewer');assert.equal(st.canReview,true);assert.equal(st.canAccept,false);
    assert.equal((await f.post(f.C,controlDecision(st,p),randomUUID(),'reviewer')).statusCode,409);const r=await f.reviewControl(p,'return');assert.equal(r.amounts.roofUsPositionCents,'-300000');
    const second=await f.prepareControl({externalCents:'200002'});assert.equal(second.position.sha256,next.sha256);assert.equal(second.amounts.differenceCents,'2');
    assert.deepEqual((await f.get(f.C+'/revisions/1')).json().event,p);assert.equal((await financeManifest(f.db.pool,f.restricted)).wipExternalControlEvents?.[0]?.restricted,true);
  }finally{await f.close();}
});
