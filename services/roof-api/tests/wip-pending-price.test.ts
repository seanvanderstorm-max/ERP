import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createRecord} from '../src/commands/receipt.js';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {createApp} from '../src/http/app.js';
import {fileHead} from './helpers/depreciation-file.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';
import {assignedWorkpaper,bridgePath,changePath} from './helpers/wip-price.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
const D='/wip-workpaper/pending-changes';
const first={action:'record_pending_change',expectedRevision:0,expectedSha256:null,kind:'disputed_change',reference:'Field issue 15',sourceParty:'School procurement office',
  observedDate:'2025-09-03',amountCents:null,description:'Owner is disputing the added parapet work.',evidence:{kind:'external_reference',reference:'Email archive dispute 15',sha256:'4'.repeat(64)},reason:null};
test('an external dispute can stay unpriced, gain an observed amount and close without ever changing the signed contract price',async()=>{
  const f=await assignedWorkpaper();
  try{
    const initial=(await f.get(f.B)).json(),saved=wipSaved(await f.post(f.B,f.bridgeCommand(initial))),report=async(day:string)=>(await f.get(bridgePath+day+'/pending')).json();
    const savedReport=await report(f.cutoff);assert.equal(savedReport.accepted.sha256,saved.sha256);assert.equal(savedReport.accepted.closingCents,'10000000');
    const key=randomUUID(),a=wipSaved(await f.post(D,first,key)),P=D+'/'+a.changeId;
    let row=(await report('2025-09-03')).items[0];assert.equal(row.amountCents,null);assert.equal(row.id,a.id);assert.equal(row.revision,1);assert.equal(row.sourceKind,'disputed_change');
    assert.deepEqual((await report('2025-09-02')).items,[]);assert.deepEqual((await f.post(D,first,key)).json().event,a);
    const next={...first,...fileHead(a),amountCents:'-15000',observedDate:'2025-09-10',reason:'Written proposed deduction received.'};
    const b=wipSaved(await f.post(P,next));row=(await report(f.cutoff)).items[0];assert.equal(row.amountCents,'-15000');assert.equal(row.id,b.id);
    assert.deepEqual((await f.app.inject({url:row.apiPath,headers:{authorization:'writer'}})).json().event,b);assert.equal((await report('2025-09-09')).items[0].id,a.id);
    const close={action:'close_pending_change',...fileHead(b),disposition:'declined',resolvedDate:'2025-10-15',reason:'Customer withdrew the request after inspection.',evidence:{kind:'external_reference',reference:'Signed report 17',sha256:'5'.repeat(64)}};
    assert.equal((await f.post(P,{...close,resolvedDate:'2025-09-01'})).statusCode,400);
    const ended=wipSaved(await f.post(P,close));assert.deepEqual(ended.data,b.data);assert.equal((await report('2025-10-14')).items[0].id,b.id);
    assert.deepEqual((await report(f.cutoff)).items,[]);assert.deepEqual((await report(f.cutoff)).accepted,savedReport.accepted);assert.deepEqual((await f.get(f.B)).json().latest,saved);
    assert.equal((await f.post(P,close)).statusCode,409);assert.equal((await f.get(P)).json().canClose,false);
    const reopened=wipSaved(await f.post(P,{...next,...fileHead(ended),observedDate:'2025-10-21',amountCents:'0',reason:'Customer reopened the items; zero priced correction received.'}));
    assert.equal((await report(f.cutoff)).items[0].amountCents,'0');assert.equal((await report(f.cutoff)).items[0].id,reopened.id);
    const pending=wipSaved(await f.post(changePath,f.observed('Signed copy in review','2200','9'.repeat(64))));
    assert.ok((await report(f.cutoff)).items.some((s:V)=>s.sourceKind==='signed_change_awaiting_review'&&s.sha256===pending.sha256));wipSaved(await f.verify(pending));
    assert.ok(!(await report(f.cutoff)).items.some((s:V)=>s.sourceKind==='signed_change_awaiting_review'));assert.equal((await report(f.cutoff)).accepted.sha256,saved.sha256);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.deepEqual(manifest.wipPendingChangeEvents?.map((v:V)=>v.event.sha256),[a.sha256,b.sha256,ended.sha256,reopened.sha256]);
  }finally{await f.close();}
});
test('private change documentation is protected and a manually entered job can record a sourced request before signing its base contract',async()=>{
  const f=await manualClaimFixture({multiBranchWriters:true});
  try{
    const job=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,branchId:f.job.branchId,
      name:'Manual uninsured warehouse roofing',number:'T-99'}})).result.record;
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:job.id,key:randomUUID(),filename:'dispute.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nPrice dispute\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const J='/v1/jobs/'+job.id,post=(url:string,payload:V)=>f.app.inject({method:'POST',url:J+url,payload,headers:{authorization:'writer','idempotency-key':randomUUID()}});
    const p={...first,kind:'pending_supplement',evidence:{kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256}};
    const a=wipSaved(await post(D,p));const reported=(await f.app.inject({url:J+bridgePath+f.day+'/pending',headers:{authorization:'writer'}})).json();
    assert.equal(reported.accepted,null);assert.deepEqual(reported.items.map((r:V)=>[r.sourceKind,r.sha256]),[['direct_pending_supplement',a.sha256]]);
    const archive=await financeManifest(f.db.pool,f.writer);assert.equal(archive.wipPendingChangeEvents?.[0]?.event.sha256,a.sha256);assert.equal(archive.jobSignedBaseEvents,undefined);
    const limited={...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')},app=createApp({pool:f.db.pool,authenticate:async()=>limited});
    try{
      const restricted=(await app.inject({url:J+bridgePath+f.day+'/pending',headers:{authorization:'limited'}})).json();
      assert.equal(restricted.jobScope,'restricted');assert.deepEqual(restricted.items,[]);assert.ok(!JSON.stringify(restricted).includes(a.changeId));
      assert.equal((await app.inject({url:J+D+'/'+a.changeId+'/revisions/1',headers:{authorization:'limited'}})).statusCode,403);
      assert.equal((await financeManifest(f.db.pool,limited)).wipPendingChangeEvents?.[0]?.restricted,true);
    }finally{await app.close();}
    assert.equal((await f.app.inject({url:J+D,headers:{authorization:'offsite'}})).statusCode,404);
    const update={...p,...fileHead(a),amountCents:'1750',reason:'Source amount now supplied.'};
    const race=await Promise.all([post(D+'/'+a.changeId,update),post(D+'/'+a.changeId,{...update,amountCents:'1850'})]);
    assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);assert.equal((await f.app.inject({url:J+D+'/'+a.changeId+'/revisions/1',headers:{authorization:'writer'}})).json().event.sha256,a.sha256);
    assert.equal((await post(D,{...p,amountCents:'1.999'})).statusCode,400);
    assert.equal((await post(D,{...p,observedDate:'9999-12-31'})).statusCode,400);
  }finally{await f.close();}
});
