import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {uploadDocument} from '../src/documents/service.js';
import {stableJSON} from '../src/estimates/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {fileHead} from './helpers/depreciation-file.js';
import {approvedBranchPolicy,assignPolicy,assignmentPath,workpaperMapping} from './helpers/wip-assignment.js';
import {closeAction,closeCmd,closeFixture} from './helpers/wip-close.js';
import {positionDecision,positionDraft} from './helpers/wip-position.js';
import {saveRollforward} from './helpers/wip-rollforward.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';

async function secondJob(f:Awaited<ReturnType<typeof closeFixture>>){
  const job=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,branchId:f.job.branchId,name:'Private bonded shop project',number:'WIP-HANDOFF-SECOND'}})).result.record;
  const J='/v1/jobs/'+job.id,get=(path:string)=>f.app.inject({url:J+path,headers:{authorization:'writer'}}),state=async(path:string)=>(await get(path)).json();
  const post=(path:string,payload:V,key:string=randomUUID(),who='writer')=>f.app.inject({method:'POST',url:J+path,headers:{authorization:who,'idempotency-key':key},payload});
  const document=(await uploadDocument(f.db.pool,f.writer,{jobId:String(job.id),key:randomUUID(),filename:'private-work-contract.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nPrivate contract\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
  const base=wipSaved(await post('/signed-base',{...f.baseInput,evidence:{kind:'job_document',documentId:document.document.id,versionId:document.version.id,sha256:document.version.sha256}}));
  const signed=wipSaved(await post('/signed-base',{action:'verify',...fileHead(base),reviewNote:'Independently checked signed document.'},randomUUID(),'reviewer'));
  const mapping=await workpaperMapping({...f,W:'/wip-workpaper/contract-facts',get,post,cite:{...f.cite,baseRevision:signed.revision,baseSha256:signed.sha256}});
  const policy=await approvedBranchPolicy(f,{name:'Separate signed obligations',method:'point_in_time_acceptance'});
  wipSaved(await post(assignmentPath+'/'+f.cutoff,assignPolicy(mapping.obligations,policy.policy,policy.review)));const B='/wip-workpaper/price-bridges/'+f.cutoff;
  wipSaved(await post(B,f.bridgeCommand(await state(B))));
  return {job,finish:async()=>{
    const A='/wip-workpaper/acceptances/'+f.cutoff,a=await state(A);
    const accepted=wipSaved(await post(A,{action:'record_acceptance',expectedRevision:0,expectedSha256:null,assignmentRevision:a.assignment.revision,assignmentSha256:a.assignment.sha256,obligationCode:'ROOFING',
      mode:'observed',signer:'Owner',acceptedDate:f.cutoff,reference:'Owner accepts the documented roof portion',reason:'Reviewed signed acceptance of roof scope.',evidence:{kind:'external_reference',reference:'Signed completion',sha256:'a'.repeat(64)},
      allocatedCents:'500000',priceRevision:a.price.revision,priceSha256:a.price.sha256,allocationBasis:'The signed pricing schedule identifies this amount.'}));
    wipSaved(await post(A,{action:'review_acceptance',...fileHead(accepted),targetId:accepted.id,targetSha256:accepted.sha256,decision:'verify',reason:'Independently checked the signed acceptance.'},randomUUID(),'reviewer'));
    const bill='/wip-workpaper/billings/'+f.cutoff;wipSaved(await post(bill,f.saveBills(await state(bill))));
    const p='/wip-workpaper/positions/'+f.cutoff,draft=wipSaved(await post(p,positionDraft(await state(p))));
    wipSaved(await post(p,positionDecision(await state(p),draft),randomUUID(),'reviewer'));wipSaved(await post(p+'/rollforward',saveRollforward(await state(p+'/rollforward'))));
    const z=p+'/close',prep=wipSaved(await post(z,closeCmd(await state(z))));return wipSaved(await post(z,closeAction('review_close',await state(z),prep),randomUUID(),'reviewer'));
  }};
}
test('branch handoff includes two real, independently frozen jobs, reports unfinished and restricted coverage, independently ties cents and original source editions, and reproduces old reviewed bytes',async()=>{
  const f=await closeFixture();try{
    const H='/v1/branches/'+f.job.branchId+'/wip-controller-handoff',query=async(who='writer')=>(await f.app.inject({url:H+'?cutoff='+f.cutoff,headers:{authorization:who}})).json();
    const issue=(pack:V,key=randomUUID(),who='writer')=>f.app.inject({method:'POST',url:H+'/reviews',headers:{authorization:who,'idempotency-key':key},payload:{cutoff:f.cutoff,packSha256:pack.sha256,reason:'Controller reviewed the dated branch workpapers and the source coverage.'}});
    assert.equal((await query()).canExport,false);const firstFrozen=await f.decideClose('review_close',await f.prepareClose()),second=await secondJob(f);
    const preview=(await query()).pack;assert.equal(preview.coverage.knownWithoutAcceptedCloseCount,1);assert.equal(preview.workpapers.length,1);assert.equal(preview.workpapers[0].close.sha256,firstFrozen.sha256);
    const k=randomUUID(),original=await issue(preview,k);assert.equal(original.statusCode,201,original.body);const r=original.json().receipt;assert.equal(r.packSha256,preview.sha256);assert.deepEqual((await issue(preview,k)).json().receipt,r);
    const secondFrozen=await second.finish();assert.equal((await issue(preview)).statusCode,409);const pack=(await query()).pack;
    assert.equal(pack.workpapers.length,2);assert.equal(pack.coverage.knownWithoutAcceptedCloseCount,0);assert.equal(pack.totals.earnedCents,'3700000');assert.equal(pack.totals.grossBilledCents,'3500000');
    assert.equal(pack.totals.positionCents,'200000');assert.equal(pack.totals.overbilledCents,'300000');assert.equal(pack.totals.underbilledCents,'500000');assert.equal(pack.totals.retainedIncludedCents,'350000');
    assert.equal(pack.totals.controlCount,1);assert.equal(pack.totals.uncontrolledCount,1);assert.equal(pack.totals.controlledPositionCents,'-300000');assert.equal(pack.totals.externalControlCents,'-301537');
    assert.equal(pack.totals.differenceCents,'1537');assert.equal(pack.totals.openDifferenceCents,'1537');assert.equal(pack.totals.openItemCount,1);
    const pt=pack.workpapers.find((j:V)=>j.job.id===second.job.id);assert.equal(pt.close.sha256,secondFrozen.sha256);assert.equal(pt.control,null);assert.equal(pt.measurement,null);assert.equal(pt.acceptances[0].allocatedCents,'500000');
    const full=await issue(pack);assert.equal(full.statusCode,201,full.body);const receipt=full.json().receipt;
    const download=(path:string,who='writer')=>f.app.inject({url:path,headers:{authorization:who}}),old=await download(r.downloadPath);assert.equal(old.statusCode,200);assert.equal(old.body,stableJSON(preview)+'\n');
    const bytes=await download(receipt.downloadPath);assert.equal(bytes.statusCode,200);assert.equal(bytes.body,stableJSON(pack)+'\n');assert.equal(bytes.rawPayload.byteLength,receipt.byteLength);
    assert.equal(createHash('sha256').update(bytes.rawPayload).digest('hex'),receipt.byteSha256);assert.equal(bytes.headers['x-content-sha256'],receipt.byteSha256);assert.equal(bytes.headers['x-roofus-pack-sha256'],pack.sha256);
    const {sha256,...body}=bytes.json();assert.equal(proposalHash(body),sha256);assert.equal(sha256,receipt.packSha256);assert.notEqual(sha256,receipt.byteSha256);
    for(const row of pack.workpapers)for(const [key,value] of Object.entries(row.sourcePaths)){if(!value)continue;const paths=Array.isArray(value)?value:[value];const events=Array.isArray(row[key])?row[key]:[row[key]];
      for(const [i,path] of paths.entries()){const source=(await download(String(path))).json().event;assert.deepEqual(source,events[i]);}}
    const scoped=(await query('restricted')).pack;assert.equal(scoped.coverage.restrictedSourceScope,true);assert.equal(scoped.workpapers.length,1);assert.ok(!JSON.stringify(scoped).includes('Private bonded shop'));
    assert.equal((await download(receipt.downloadPath,'restricted')).statusCode,403);assert.equal((await download(r.downloadPath,'restricted')).statusCode,200);
    assert.equal((await issue(pack,randomUUID(),'restricted')).statusCode,409);assert.equal((await issue(scoped,randomUUID(),'restricted')).statusCode,201);
    const history=(await download(H+'/reviews?cutoff='+f.cutoff+'&limit=1')).json();assert.equal(history.items.length,1);assert.ok(history.nextAfterId);
    const next=(await download(H+'/reviews?cutoff='+f.cutoff+'&limit=1&afterId='+history.nextAfterId)).json();assert.notEqual(next.items[0].id,history.items[0].id);
    assert.equal((await financeManifest(f.db.pool,f.writer)).wipControllerHandoffReceipts?.length,3);assert.ok((await financeManifest(f.db.pool,f.restricted)).wipControllerHandoffReceipts?.some((x:V)=>x.restricted));
  }finally{await f.close();}
});
test('receipt bytes, logical source digest and review identity detect damaged exports and cannot be retrieved from another branch',async()=>{
  const f=await closeFixture();try{
    await f.decideClose('review_close',await f.prepareClose());const H='/v1/branches/'+f.job.branchId+'/wip-controller-handoff',headers={authorization:'writer'},pack=(await f.app.inject({url:H+'?cutoff='+f.cutoff,headers})).json().pack;
    const payload={cutoff:f.cutoff,packSha256:pack.sha256,reason:'Review and issue the original whole-cent packet.'},req={method:'POST' as const,url:H+'/reviews',headers:{...headers,'idempotency-key':randomUUID()},payload};
    const both=await Promise.all([f.app.inject(req),f.app.inject(req)]);assert.deepEqual(both.map(r=>r.statusCode).sort(),[200,201]);const receipt=both[0]!.json().receipt;
    assert.equal((await f.app.inject({...req,payload:{...payload,reason:'Different purpose'}})).statusCode,409);
    assert.equal((await f.app.inject({url:receipt.downloadPath.replace(String(f.job.branchId),randomUUID()),headers})).statusCode,403);
    await withScope(f.db.owner,f.writer,async client=>{
      const damaged=await client.query('UPDATE roof_ops.wip_controller_handoff_receipt SET packet=set_byte(packet,0,0) WHERE id=$1',[receipt.id]);
      assert.equal(damaged.rowCount,1);
    });
    assert.equal((await f.app.inject({url:receipt.downloadPath,headers})).statusCode,503);
  }finally{await f.close();}
});
