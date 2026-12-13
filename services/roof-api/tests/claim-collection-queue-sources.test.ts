import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Pool} from 'pg';
import type {RequestContext} from '../src/auth/context.js';
import type {V} from '../src/claims/amendment-base.js';
import {claimCollectionQueueSources} from '../src/claim-collections/claim-collection-queue-sources.js';
import {withScope} from '../src/db/scope.js';
import {deficiencyFixture} from './helpers/depreciation-deficiency.js';
import {depreciationFixture,fileHead} from './helpers/depreciation-file.js';
import {mortgageDrawFixture} from './helpers/mortgage-draw.js';

type Fixture={writer:RequestContext;db:{pool:Pool};job:V;day:string};
function queue(f:Fixture,ctx=f.writer) {
  return withScope(f.db.pool,ctx,c=>claimCollectionQueueSources(c,ctx,f.job,f.day),true);
}
function event(response:{statusCode:number;body:string;json:()=>V}):V {
  assert.equal(response.statusCode,201,response.body);
  return response.json().event;
}

test('mortgage actions retain the actual owner, date and original action ID through reassignment or completion',async()=>{
  const f=await mortgageDrawFixture();
  try{
    const inspection=event(await f.post(f.C,f.schedule));
    const request={action:'request_document',...fileHead(inspection),documentName:'Signed completion certificate',ownerName:'Lender desk',
      requestedDate:null,dueDate:f.day,sourceReference:'Lender checklist A'};
    const first=event(await f.post(f.C,request));
    const undated=event(await f.post(f.C,{...request,...fileHead(first),documentName:'Undated W-9',dueDate:null}));
    const change=event(await f.post(f.C,{action:'revise_document_request',...fileHead(undated),itemId:first.id,requestSha256:first.sha256,
      ownerName:'Project manager',dueDate:f.day,reason:'Written change in responsibility',sourceReference:'Lender checklist B'}));
    const rows=await queue(f);
    assert.equal(rows.length,2);
    const document=rows.find(row=>row.actionKind==='mortgage_document')!;
    assert.deepEqual([document.recordId,document.actionId,document.source.sha256,document.ownerName,document.sourceReference],
      [f.check.checkId,first.id,change.sha256,'Project manager','Lender checklist B']);
    const scheduled=rows.find(row=>row.actionKind==='mortgage_inspection')!;
    assert.deepEqual([scheduled.actionId,scheduled.source.sha256,scheduled.dueDate,scheduled.claimId],[inspection.id,inspection.sha256,f.schedule.scheduledDate,f.claim.id]);
    const done=event(await f.post(f.C,{action:'complete_document',...fileHead(change),itemId:first.id,requestSha256:change.sha256,completedDate:f.day,
      evidence:{kind:'external_reference',reference:'Lender accepted receipt',sha256:null}}));
    event(await f.post(f.C,{action:'record_inspection_outcome',...fileHead(done),inspectionId:inspection.id,appointmentSha256:inspection.sha256,
      outcomeDate:f.day,outcome:'not_performed',reportedBy:'Lender desk',findings:'No access on the stated date',
      evidence:{kind:'external_reference',reference:'Lender cancellation notice',sha256:null}}));
    assert.deepEqual(await queue(f),[]);
    await assert.rejects(queue(f,{...f.writer,branchIds:[]}),{status:403});
    await assert.rejects(queue(f,{...f.writer,grants:f.writer.grants.filter(g=>g!=='claims:read')}),{status:403});
  }finally{await f.close();}
});

test('a filing task follows the original file and latest actual deadline and disappears after withdrawal',async()=>{
  const f=await depreciationFixture();
  try{
    const source=await f.statement(null,'8000','Carrier settlement'),opening=event(await f.post(f.F,f.open(source)));
    assert.deepEqual(await queue(f),[]);
    const data={issuerName:'Claims department',noticeDate:f.day,sourceReference:'Carrier notice 120'};
    const original=event(await f.post(f.F,{action:'record_deadline',...fileHead(opening),...data,deadlineDate:'2030-01-01'}));
    const revised=event(await f.post(f.F,{action:'replace_deadline',...fileHead(original),...data,deadlineDate:'2030-02-01',
      deadlineSha256:original.sha256,reason:'Carrier extended the filing date',sourceReference:'Carrier notice 121'}));
    const [action]=await queue(f);
    assert.ok(action);
    assert.deepEqual([action.kind,action.recordId,action.actionId,action.dueDate,action.source.sha256,action.ownerName,action.amountCents],
      ['depreciation',opening.id,opening.id,'2030-02-01',revised.sha256,null,null]);
    event(await f.post(f.F,{action:'withdraw_deadline',...fileHead(revised),...data,deadlineSha256:revised.sha256,reason:'Carrier withdrew its notice'}));
    assert.deepEqual(await queue(f),[]);
  }finally{await f.close();}
});

test('a filed packet has no outstanding filing task and a replied deficiency has no outstanding staff reply task',async()=>{
  const f=await deficiencyFixture();
  try{
    const deadline=event(await f.post(f.F,{action:'record_deadline',...fileHead(f.filed),noticeDate:f.day,deadlineDate:f.day,
      issuerName:'Carrier',sourceReference:'Previously received notice'}));
    assert.deepEqual(await queue(f),[]);
    const request=event(await f.post(f.F,{...f.request,...fileHead(deadline),dueDate:f.day,amountCents:'125'}));
    const [action]=await queue(f);
    assert.ok(action);
    assert.deepEqual([action.actionKind,action.source.sha256,action.actionId,action.amountCents,action.sourceReference],
      ['depreciation_deficiency',request.sha256,request.id,'125',f.request.carrierReference]);
    const reply=event(await f.post(f.F,{action:'record_deficiency_reply',...fileHead(request),deficiencyId:request.id,deficiencySha256:request.sha256,
      filingSha256:f.filed.sha256,replyDate:f.day,replyText:'Attached the requested roof photo.',recipientName:null,deliveryReference:'Portal reply 254',
      evidence:{kind:'external_reference',reference:'Actual reply receipt 254',sha256:null}}));
    assert.deepEqual(await queue(f),[]);
    event(await f.post(f.F,{action:'void_deficiency_reply',...fileHead(reply),deficiencyId:request.id,replySha256:reply.sha256,
      reason:'Reply was addressed to the wrong carrier',sourceReference:'Correction 255'}));
    assert.deepEqual(await queue(f),[action]);
  }finally{await f.close();}
});
