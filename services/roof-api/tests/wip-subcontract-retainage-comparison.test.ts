import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {workpaperFixture,wipSaved,type V} from './helpers/wip-workpaper.js';
const R='/wip-workpaper/subcontract-retainage-sources',A='/wip-workpaper/subcontract-retainage/2025-10-31';
function hold(p:V={}){
  return {action:'record_subcontract_retainage',expectedRevision:0,expectedSha256:null,kind:'hold',sourceSystem:'QuickBooks US',accountReference:'Tarrant live books',vendor:'Summit Flashing',
    agreementReference:'SUB-045',documentKey:'AP-1503',reference:'1503',lineReference:'L-02',sourceDate:'2025-10-06',description:'Subcontract membrane roof installation payable including its held portion.',
    grossPayableCents:'2000000',amountCents:'200000',original:null,evidence:{kind:'external_reference',reference:'Posted AP / subcontract ledger',sha256:'3'.repeat(64)},reason:null,...p};
}
function release(e:V,p:V={}){
  return hold({kind:'release',documentKey:'PAY-224',reference:'Payment 224',sourceDate:'2025-10-25',grossPayableCents:null,amountCents:'75000',
    original:{sourceId:e.sourceId,revision:e.revision,sha256:e.sha256},description:'Release from the existing subcontractor hold under the closeout certificate.',...p});
}
async function setup(){
  const f=await workpaperFixture({signedDate:'2020-03-01'}),review=(e:V,who='reviewer')=>f.post(R+'/'+e.sourceId,{action:'review_subcontract_retainage',...fileHead(e),decision:'verify',reason:'Verified source and related payable.'},randomUUID(),who);
  const record=async(cmd:V,prev?:V)=>wipSaved(await review(wipSaved(await f.post(prev?R+'/'+prev.sourceId:R,cmd))));return {...f,review,record};
}
test('posted payable and release observations preserve zero incremental job cost, deduplicate reporting mirrors, and reveal exact original evidence before and after the release date',async()=>{
  const f=await setup();try{
    const p=wipSaved(await f.post(R,hold()));assert.equal((await f.review(p,'writer')).statusCode,409);const h=wipSaved(await f.review(p));
    await f.record(hold({sourceSystem:'Supplier portal report'}));const r=await f.record(release(h));await f.record(release(h,{sourceSystem:'Payment export'}));
    const get=async(suffix:string)=>(await f.get(suffix)).json();const summary=await get(A);
    assert.deepEqual(summary.totals,{grossPayableCents:'2000000',heldCents:'200000',releasedCents:'75000',remainingHeldCents:'125000',incrementalCostCents:'0'});
    const items=(await get(A+'/sources')).items;assert.equal(items.length,2);const original=items.find((g:V)=>g.source.kind==='hold'),child=items.find((g:V)=>g.source.kind==='release');
    assert.equal(original.balance.remainingHeldCents,'125000');assert.equal(child.originalKey,original.key);assert.equal(child.source.original.sha256,h.sha256);assert.equal(child.balance,null);
    assert.equal(original.reports.length,2);assert.equal(child.reports.length,2);
    const first=await get(A+'/sources?limit=1'),next=await get(A+'/sources?limit=1&afterKey='+first.nextAfterKey);assert.deepEqual([first.items[0].key,next.items[0].key],items.map((g:V)=>g.key));
    assert.equal((await get(A.replace('10-31','10-15'))).totals.remainingHeldCents,'200000');
    assert.deepEqual((await get(R+'/'+r.sourceId+'/revisions/2')).event,r);assert.equal((await get(A+'/native-context')).financialEffect,'none');
    assert.equal((await financeManifest(f.db.pool,f.writer)).wipSubcontractRetainageSourceEvents?.length,8);
  }finally{await f.close();}
});
test('competing releases conserve the held balance, inherit private proof and reject the wrong agreement, surplus amount, future date and impossible gross',async()=>{
  const f=await setup();try{
    const h=await f.record(hold());assert.equal((await f.post(R,hold({amountCents:'2000001'}))).statusCode,400);
    assert.equal((await f.post(R,release(h,{agreementReference:'Other subcontract'}))).statusCode,409);assert.equal((await f.post(R,release(h,{sourceDate:'2025-09-01'}))).statusCode,409);
    assert.equal((await f.post(R,release(h,{sourceDate:'2099-11-01'}))).statusCode,400);
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'private-ap.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nAP proof\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const evidence={kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256};
    const a=wipSaved(await f.post(R,release(h,{amountCents:'130000',evidence}))),b=wipSaved(await f.post(R,release(h,{documentKey:'PAY-225',amountCents:'130000',evidence})));
    const responses=await Promise.all([f.review(a),f.review(b)]);assert.deepEqual(responses.map(r=>r.statusCode).sort(),[201,409]);assert.equal((await f.get(A)).json().totals.remainingHeldCents,'70000');
    const restricted=(await f.get(A,'restricted')).json();assert.equal(restricted.complete,false);assert.equal(restricted.totals,null);assert.equal((await f.get(A+'/sources','restricted')).json().items[0].balance,null);
    assert.equal((await f.post(R+'/'+h.sourceId,{...hold({amountCents:'120000'}),...fileHead(h),reason:'Rechecked the original hold.'})).statusCode,409);
    await f.record(release(h,{documentKey:'PAY-BAL',amountCents:'70000'}));assert.equal((await f.get(A)).json().totals.remainingHeldCents,'0');
    assert.equal((await f.post(R,release(h,{documentKey:'PAY-EXTRA',amountCents:'1'}))).statusCode,409);
    const privateH=await f.record(hold({documentKey:'AP-PRIVATE',evidence}));assert.equal((await f.post(R,release(privateH,{documentKey:'REL-PRIVATE'}),randomUUID(),'restricted')).statusCode,403);
  }finally{await f.close();}
});
test('differing reported line amounts require reconciliation and preserve prior verified entries; releases never write costs or disbursements',async()=>{
  const f=await setup();try{
    const h=await f.record(hold()),mirror=await f.record(hold({sourceSystem:'Old external report',amountCents:'190000'}));
    assert.equal((await f.get(A)).json().totals,null);assert.equal((await f.get(A+'/sources')).json().items[0].status,'conflict');
    await f.record({...hold({sourceSystem:'Old external report'}),...fileHead(mirror),reason:'Corrected reporting copy to the posted line.'},mirror);
    const k=randomUUID(),payload=release(h),x=wipSaved(await f.post(R,payload,k));assert.deepEqual((await f.post(R,payload,k)).json().event,x);wipSaved(await f.review(x));
    assert.equal((await f.get(A)).json().totals.remainingHeldCents,'125000');assert.equal((await f.get(R+'/'+mirror.sourceId+'/revisions/2')).json().event.data.amountCents,'190000');
    const untouched=await f.db.owner.query('SELECT (SELECT count(*) FROM roof_ops.cost_record WHERE job_id=$1)::int AS costs,(SELECT count(*) FROM roof_ops.wip_cost_source_event WHERE job_id=$1)::int AS wip',[f.job.id]);
    assert.deepEqual(untouched.rows[0],{costs:0,wip:0});
  }finally{await f.close();}
});
