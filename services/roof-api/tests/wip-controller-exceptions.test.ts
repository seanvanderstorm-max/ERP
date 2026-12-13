import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {closeFixture} from './helpers/wip-close.js';
import {measurementFixture} from './helpers/wip-measurement.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('branch controller queue finds an assigned outstanding difference by owner and cutoff, preserves dated dispositions and exact original private permissions, and pages across independent decisions',async()=>{
  const f=await closeFixture();try{
    const Q='/v1/branches/'+f.job.branchId+'/wip-controller-exceptions',query=(rest:string,day=f.cutoff,who='writer')=>f.app.inject({url:Q+'?cutoff='+day+'&'+rest,headers:{authorization:who}});
    const assigned=(await query('owner=TONYA&status=open')).json().items;assert.equal(assigned.length,1);assert.equal(assigned[0].kind,'reconciling_item');assert.equal(assigned[0].amountCents,'1537');
    assert.equal(assigned[0].source.sha256,f.item.sha256);assert.equal((await f.app.inject({url:assigned[0].source.apiPath,headers:{authorization:'writer'}})).json().event.id,f.item.id);
    assert.deepEqual((await query('kind=control_difference')).json().items,[]);assert.deepEqual((await query('kind=reconciling_item&owner=Missing')).json().items,[]);
    assert.equal((await query('owner=Tonya&unassigned=true')).statusCode,400);assert.equal((await f.app.inject({url:Q.replace(String(f.job.branchId),randomUUID())+'?cutoff='+f.cutoff,headers:{authorization:'writer'}})).statusCode,403);
    const prep=await f.prepareClose(),first=(await query('status=all&limit=1')).json();assert.ok(first.nextAfterKey);
    const second=(await query('status=all&limit=1&afterKey='+first.nextAfterKey)).json();assert.notEqual(first.items[0].key,second.items[0].key);
    assert.equal((await query('status=resolved&limit=1&afterKey='+first.nextAfterKey)).statusCode,400);
    const frozen=await f.decideClose('review_close',prep);assert.equal((await query('kind=cutoff_close&status=resolved')).json().items[0].source.sha256,frozen.sha256);
    await f.resolveItem(f.item,'2025-11-08');assert.equal((await query('kind=reconciling_item&status=open','2025-11-07')).json().items[0].source.sha256,f.item.sha256);
    assert.equal((await query('kind=reconciling_item&status=resolved','2025-11-08')).json().items[0].status,'resolved');
    const fresh=await f.reviewControl(await f.prepareControl({accountReference:'Separate external ledger for the school',externalCents:'300001'}));
    assert.equal((await query('kind=control_difference&unassigned=true')).json().items[0].source.sha256,fresh.sha256);
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'restricted-control.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nPrivate control\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    await f.reviewControl(await f.prepareControl({externalCents:'300003',accountReference:'Private external ledger',evidence:{kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256}}));
    assert.deepEqual((await query('kind=control_difference',f.cutoff,'restricted')).json().items,[]);
  }finally{await f.close();}
});
test('unusable cost bases, actual completion overages and forecast losses reach their exact source and disappear from open filters after the actual cutoff evidence changes',async()=>{
  const f=await measurementFixture();try{
    const query=async(kind:string,status='open')=>(await f.app.inject({url:'/v1/branches/'+f.job.branchId+'/wip-controller-exceptions?cutoff='+f.cutoff+'&kind='+kind+'&status='+status,headers:{authorization:'writer'}})).json().items;
    const invalid=await f.make('-3200000');const errors=await query('cost_basis');assert.ok(errors.some((r:V)=>r.source.sha256===invalid.sha256&&r.decision.includes('zero')));
    const over=await f.make('-1200000');assert.ok((await query('cost_basis','resolved')).length>0);const current=await query('completion_ceiling');assert.equal(current[0].amountCents,'1200000');assert.equal(current[0].source.sha256,over.sha256);
    const C=f.M+'/completion-ceiling',s=(await f.get(C)).json();const review=wipSaved(await f.post(C,{action:'decide_ceiling',expectedRevision:0,expectedSha256:null,candidateSha256:s.candidate.sha256,
      decision:'apply_contract_ceiling',decisionDate:f.cutoff,reason:'The signed price caps cumulative earnings.',evidence:{kind:'external_reference',reference:'Controller decision',sha256:'d'.repeat(64)}},randomUUID(),'reviewer'));
    assert.equal((await query('completion_ceiling','resolved'))[0].source.sha256,review.sha256);assert.deepEqual(await query('completion_ceiling'),[]);
    const loss=await f.make('12000000');assert.equal((await query('forecast_loss'))[0].source.sha256,loss.sha256);assert.equal((await query('completion_ceiling','resolved'))[0].source.sha256,loss.sha256);
    assert.ok((await query('forecast_loss'))[0].apiPath.endsWith('/loss-reviews/'+f.cutoff));
  }finally{await f.close();}
});
