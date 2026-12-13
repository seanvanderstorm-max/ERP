import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {depreciationEvidenceFixture} from './helpers/depreciation-evidence.js';
import {fileHead} from './helpers/depreciation-file.js';

test('individual completion obligations retain named sources, real proof and outstanding siblings, including sourced corrections and withdrawals',async()=>{
  const f=await depreciationEvidenceFixture();
  try{
    const first=(await f.get(f.F)).json();assert.equal(first.canManageEvidence,true);assert.equal((await f.get(f.F,'reader')).json().canManageEvidence,false);
    assert.equal(first.completionChecklist.outstandingCount,2);assert.equal(first.file.completionChecklist.items[0].ownerName,null);
    assert.equal((await f.requireItem(f.b,' PAID  FINAL INVOICE ')).statusCode,409);
    const proof={kind:'external_reference',reference:'Original photo set A',sha256:null},cmd=f.complete(f.b,f.a,proof),key=randomUUID();
    assert.equal((await f.post(f.F,{...cmd,completedDate:'9999-01-01'})).statusCode,400);
    assert.equal((await f.post(f.F,{...cmd,requirementSha256:f.b.sha256})).statusCode,409);
    const observed=await Promise.all([f.post(f.F,cmd,key),f.post(f.F,cmd,key)]);assert.deepEqual(observed.map(r=>r.statusCode).sort(),[200,201]);const c=observed[0]!.json().event;
    let list=(await f.get(f.F)).json().completionChecklist;assert.deepEqual([list.outstandingCount,list.completedCount,list.withdrawnCount],[1,1,0]);
    assert.deepEqual(list.items[0].completion.evidence,proof);assert.equal(list.items[0].completion.completedDate,null);assert.equal(list.items[1].status,'outstanding');
    const retract={action:'retract_completion_evidence',...fileHead(c),itemId:f.a.id,completionSha256:c.sha256,reason:'Photo shows the wrong elevation',sourceReference:'Reviewed photograph set'};
    const r=await f.post(f.F,retract);assert.equal(r.statusCode,201,r.body);const d=r.json().event;
    list=(await f.get(f.F)).json().completionChecklist;assert.equal(list.outstandingCount,2);assert.equal(list.items[0].completion,null);
    assert.equal(list.items[0].completionHistory[0].retraction.event.sha256,d.sha256);
    const corrected=await f.post(f.F,{...f.complete(d,f.a,{...proof,reference:'Corrected photographs A2'}),note:'North and west roof complete'});
    assert.equal(corrected.statusCode,201,corrected.body);const e=corrected.json().event;
    const withdrawal={action:'withdraw_evidence_item',...fileHead(e),itemId:f.a.id,requirementSha256:f.a.sha256,reason:'Carrier no longer requires this photo',sourceReference:'Carrier updated requirements 91'};
    const w=await f.post(f.F,withdrawal);assert.equal(w.statusCode,201,w.body);list=(await f.get(f.F)).json().completionChecklist;
    assert.deepEqual([list.outstandingCount,list.completedCount,list.withdrawnCount],[1,0,1]);assert.equal(list.items[0].completion.event.sha256,e.sha256);
    assert.equal(list.items[0].completionHistory.length,2);assert.equal(list.items[0].withdrawal.event.sha256,w.json().event.sha256);
    assert.equal((await f.post(f.F,{...retract,...fileHead(w.json().event),completionSha256:e.sha256})).statusCode,409);
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.completionChecklist,list);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents?.slice(-4).map(v=>v.event.id),[c.id,d.id,e.id,w.json().event.id]);
    assert.deepEqual((await f.post(f.F,cmd,key)).json().event,c);const renewed=await f.requireItem(w.json().event,'Completion photograph');assert.equal(renewed.statusCode,201,renewed.body);
    assert.notEqual(renewed.json().event.id,f.a.id);
  }finally{await f.close();}
});
test('private completion evidence can be inspected at the retained same-job version and needs the applicable document grant on submission',async()=>{
  const f=await depreciationEvidenceFixture(),restricted=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    const other=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,branchId:f.job.branchId,
      number:'DEPRECIATION-OTHER',name:'Other roof on this property'}})).result.record;
    const wrong=await f.file(String(other.id)),right=await f.file(f.job.id),command=f.complete(f.b,f.b,right);
    assert.equal((await f.post(f.F,{...command,evidence:wrong})).statusCode,409);
    assert.equal((await f.post(f.F,{...command,evidence:{...right,sha256:'b'.repeat(64)}})).statusCode,409);
    assert.equal((await restricted.inject({method:'POST',url:f.url+f.F,headers:{authorization:'staff','idempotency-key':randomUUID()},payload:command})).statusCode,403);
    const race=await Promise.all([f.post(f.F,command),f.post(f.F,command)]);assert.deepEqual(race.map(v=>v.statusCode).sort(),[201,409]);
    const a=race.find(v=>v.statusCode===201)!.json().event,view=(await f.get(f.F)).json();assert.equal(view.completionChecklist.items[1].status,'completed');
    assert.deepEqual(view.completionChecklist.items[1].completion.evidence,right);assert.deepEqual((await f.get(f.F+'/history')).json().items[0].data.evidence,right);
    const rows=await withScope(f.db.pool,f.writer,async c=>(await c.query('SELECT document_version_id FROM roof_ops.claim_depreciation_event WHERE id=$1',[a.id])).rows,true);
    assert.equal(rows[0].document_version_id,right.versionId);assert.equal(view.file.recoverableMaximumCents,'78000');
  }finally{await restricted.close();await f.close();}
});
