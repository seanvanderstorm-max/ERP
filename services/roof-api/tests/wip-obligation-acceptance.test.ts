import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {assignmentPath,assignPolicy} from './helpers/wip-assignment.js';
import {customerAcceptanceFixture} from './helpers/wip-acceptance.js';
import {changePath} from './helpers/wip-price.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('customer acceptance is independently checked per mapped obligation, unpriced work stays distinct, and only documented allocations consume the original signed price',async()=>{
  const f=await customerAcceptanceFixture();try{
    const s=await f.state();assert.equal(s.status,'ready');assert.deepEqual(s.items.map((i:V)=>i.status),['pending','pending']);assert.equal(s.totals.unallocatedPriceCents,'10000000');
    const cmd=f.observation(s,'MAIN','3000000'),key=randomUUID();assert.equal((await f.post(f.A,{...cmd,acceptedDate:'2025-11-01'})).statusCode,409);
    assert.equal((await f.post(f.A,{...cmd,obligationCode:'OTHER'})).statusCode,409);const a=wipSaved(await f.post(f.A,cmd,key));
    assert.equal((await f.state()).items[0].status,'pending');assert.equal((await f.post(f.A,f.decision(await f.state(),a))).statusCode,409);const v=await f.review(a);
    const accepted=await f.state();assert.equal(accepted.items[0].status,'accepted');assert.equal(accepted.items[1].status,'pending');assert.equal(accepted.items[0].active.target.sha256,a.sha256);
    assert.deepEqual(accepted.totals,{signedPriceCents:'10000000',verifiedAllocatedCents:'3000000',unallocatedPriceCents:'7000000'});assert.equal(v.financialEffect,'none');
    assert.equal((await f.post(f.A,f.observation(accepted,'FLASH','7000001'))).statusCode,409);
    const flash=wipSaved(await f.post(f.A,f.observation(accepted,'FLASH')));await f.review(flash);const unpriced=await f.state();
    assert.equal(unpriced.items[1].status,'accepted');assert.equal(unpriced.items[1].allocationStatus,'unallocated');assert.equal(unpriced.items[1].allocatedCents,null);assert.deepEqual(unpriced.totals,accepted.totals);
    const withdraw=wipSaved(await f.post(f.A,{...f.observation(unpriced,'MAIN'),mode:'withdraw',signer:null,acceptedDate:null,reason:'The owner identified the wrong roof section.'}));
    assert.equal((await f.state()).items[0].active.sha256,v.sha256);await f.review(withdraw);assert.equal((await f.state()).items[0].status,'pending');
    assert.deepEqual((await f.get(f.A+'/revisions/'+v.revision)).json().event,v);assert.deepEqual((await f.post(f.A,cmd,key)).json().event,a);
    assert.equal((await f.get(f.A+'?assignmentRevision=1')).json().status,'not_applicable');const archive=await financeManifest(f.db.pool,f.writer);assert.equal(archive.wipCustomerAcceptanceEvents?.length,6);
  }finally{await f.close();}
});
test('acceptance carries to the same mapped work on another cutoff while a later change of signed price requires fresh allocation evidence, and private proof remains scoped',async()=>{
  const f=await customerAcceptanceFixture();try{
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'acceptance.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nCustomer signed\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const s=await f.state(),a=wipSaved(await f.post(f.A,{...f.observation(s,'MAIN','3000000'),evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}}));const v=await f.review(a);
    const day='2025-11-30',other='/wip-workpaper/acceptances/'+day,B='/wip-workpaper/price-bridges/'+day;
    wipSaved(await f.post(assignmentPath+'/'+day,assignPolicy(f.acceptanceMap,f.acceptancePolicy.policy,f.acceptancePolicy.review)));
    wipSaved(await f.post(B,f.bridgeCommand((await f.get(B)).json())));let later=(await f.get(other)).json();assert.equal(later.items[0].active.sha256,v.sha256);assert.equal(later.items[0].allocationStatus,'verified');
    assert.equal(later.totals.unallocatedPriceCents,'7000000');assert.deepEqual((await f.get(other+'/revisions/'+v.revision)).json().event,v);
    const signed=wipSaved(await f.post(changePath,f.observed('November addendum','500000','7'.repeat(64))));wipSaved(await f.verify(signed));
    wipSaved(await f.post(B,f.bridgeCommand((await f.get(B)).json())));later=(await f.get(other)).json();assert.equal(later.items[0].status,'accepted');assert.equal(later.items[0].allocationStatus,'price_changed');assert.equal(later.items[0].allocatedCents,null);assert.equal(later.totals.unallocatedPriceCents,'10500000');
    const restricted=(await f.get(other,'restricted')).json();assert.equal(restricted.items[0].status,'restricted');assert.equal(restricted.items[0].active,null);assert.equal(restricted.totals.verifiedAllocatedCents,null);
    assert.equal((await f.get(f.A+'/revisions/'+v.revision,'restricted')).json().event,null);
  }finally{await f.close();}
});
