import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimCommand} from '../src/claims/service.js';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualPackageFixture,packageForClaim} from './helpers/manual-package-fixture.js';

test('claim handoff binds frozen supplement editions, outstanding requests and latest determinations to the preview and audited download',async()=>{
  const f=await manualPackageFixture({collections:true,collectionExport:true});
  try {
    const preview=async()=>{
      const response=await f.get('/handoff','reader');
      assert.equal(response.statusCode,200,response.body);
      const report=response.json();
      assert.equal(report.snapshotSha256,proposalHash(report.report));
      return report;
    };
    const download=(hash:string,actor='writer',claimId=f.claim.id)=>f.app.inject({method:'POST',url:'/v1/claims/'+claimId+'/handoff/export',
      headers:{authorization:actor},payload:{expectedSha256:hash}});
    const stale=async(previous:string)=>{
      const refused=await download(previous);
      assert.equal(refused.statusCode,409,refused.body);
      const next=await preview();
      assert.notEqual(next.snapshotSha256,previous);
      return next;
    };
    const work=(snapshot:Awaited<ReturnType<typeof preview>>)=>
      snapshot.report.supplements.items.find((item:{id:string})=>item.id===f.supplement.id).workflow;
    const effects=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.billing_record) billing,(SELECT count(*) FROM roof_ops.cash_record) cash,
      (SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,(SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal,
      (SELECT count(*) FROM roof_ops.contract) contracts,(SELECT count(*) FROM roof_ops.delivery_outbox) outbox`)).rows[0]);
    const audit=()=>withScope(f.db.owner,f.writer,async c=>(await c.query(`SELECT export_id,member_id,claim_id,snapshot_sha256,sha256,bytes::text
      FROM roof_ops.claim_handoff_export_audit WHERE claim_id=$1 ORDER BY captured_at,export_id`,[f.claim.id])).rows);
    const beforeEffects=await effects();
    const initial=await preview(),claim=f.claim,job=f.job,supp=f.supplement;
    const legacy={format:'roofus-claim-handoff-v1',financialEffect:'none',
      claim:{id:claim.id,revision:claim.revision,versionId:initial.report.claim.versionId,sha256:proposalHash(claim),carrier:f.claimData.carrier,
        claimReference:f.claimData.claimReference,lossDate:f.day,status:f.claimData.status},
      job:{id:job.id,revision:job.revision,number:job.number,name:job.name,state:job.state,branchId:job.branchId,customerId:job.customerId,propertyId:job.propertyId},
      comparison:{carrier:null,contractor:null,carrierSubtotalCents:null,contractorSubtotalCents:null,differenceCents:null,lines:[]},
      worksheet:{status:'missing',latest:null},carrierStatement:null,supplements:{count:1,requestedCents:'21000',activeLinkedCents:'0',items:[
        {id:supp.id,revision:supp.revision,sha256:proposalHash(supp),title:supp.data.title,status:'draft',requestedCents:'21000',activeLinkedCents:'0',
          activeLines:[],linkRevision:0,correctionRevision:0,journalSha256:proposalHash({links:[],corrections:[]})}]},
      heldChecks:{count:0,faceCents:null,releasedCents:null,remainingCents:null,items:[]},
      missingEvidence:['carrier_estimate','contractor_scope','variance_worksheet','carrier_statement','held_checks']};
    assert.deepEqual(initial.report,legacy);
    assert.equal(initial.snapshotSha256,proposalHash(legacy));
    const foreign=(await claimCommand(f.db.pool,f.writer,'create',{jobId:job.id,jobRevision:job.revision,data:{...f.claimData,claimReference:'OTHER-HANDOFF'}},randomUUID())).result.record;
    const privatePackage=await packageForClaim(f,foreign.id);
    await privatePackage.recordApprovedSubmission();
    assert.equal((await preview()).snapshotSha256,initial.snapshotSha256);
    assert.equal((await download(initial.snapshotSha256,'reader')).statusCode,403);
    const hidden=await f.get('/handoff','offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const sister=(await supplementCommand(f.db.pool,f.writer,'create',{claimId:claim.id,claimRevision:1,
      data:{...supp.data,title:'Unissued supplement',requestedCents:'0'}},randomUUID())).result.record;
    const ed=await f.prepare();
    assert.equal(work(await preview()).nextAction,'independent_review');
    const review=await f.review(ed,'approve'),preDispatch=await preview();
    assert.equal(work(preDispatch).nextAction,'record_external_submission');
    const add=async(path:string,body:object)=>{
      const res=await f.postPackage(path,body);
      assert.equal(res.statusCode,201,res.body);
      return res.json().event;
    };
    const first=await add('/package-submissions',f.submission(ed,review));
    const dispatched=await stale(preDispatch.snapshotSha256);
    const firstWork=work(dispatched);
    assert.deepEqual([firstWork.nextAction,firstWork.submissions[0].approvedCents,firstWork.submissions[0].latestDetermination],
      ['await_carrier_response',null,null]);
    const base='/package-submissions/'+first.id;
    const correspondence=async(note:string,dueDate:string|null,requestId:string|null=null)=>{
      const path=base+'/correspondence',state=(await f.getPackage(path)).json();
      return add(path,{expectedRevision:state.revision,expectedSha256:state.latestSha256,submissionSha256:first.sha256,observedDate:first.submittedDate,
        kind:requestId?'reply':'information_request',sourceReference:'Carrier message',note,dueDate,requestId});
    };
    const undated=await correspondence('Send photos',null),due=await correspondence('Provide estimate',first.submittedDate);
    const open=await preview();
    assert.deepEqual(work(open).submissions[0].openRequests.map((e:{id:string;note:string})=>[e.id,e.note]),
      [[due.id,'Provide estimate'],[undated.id,'Send photos']]);
    const decision=async(submitted:{id:string;sha256:string;submittedDate:string},outcome:string,cents:string,replacementReason:string|null=null)=>{
      const path='/package-submissions/'+submitted.id+'/determinations',state=(await f.getPackage(path)).json();
      return add(path,{expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,submissionSha256:submitted.sha256,
        decision:outcome,approvedCents:cents,determinationDate:submitted.submittedDate,sourceReference:'Carrier decision',reason:'Carrier reviewed scope',replacementReason});
    };
    const partial=await decision(first,'partial_approval','10000');
    const decided=await stale(open.snapshotSha256);
    assert.deepEqual([work(decided).submissions[0].approvedCents,work(decided).nextAction],['10000','reply_to_carrier']);
    const denial=await decision(first,'denial','0','Superseding carrier determination');
    const corrected=await stale(decided.snapshotSha256);
    assert.deepEqual([work(corrected).submissions[0].approvedCents,work(corrected).submissions[0].latestDetermination.sha256],['0',denial.sha256]);
    const reply=await correspondence('Shared estimate',null,due.id);
    const answered=await stale(corrected.snapshotSha256);
    assert.deepEqual(work(answered).submissions[0].openRequests.map((r:{id:string})=>r.id),[undated.id]);
    const reportedReply=work(answered).submissions[0].correspondence.find((event:{id:string})=>event.id===reply.id);
    assert.deepEqual([reportedReply.requestId,reportedReply.sha256,reportedReply.note],[due.id,reply.sha256,'Shared estimate']);
    const held=await add(base+'/lifecycle',{expectedRevision:0,expectedSha256:null,submissionSha256:first.sha256,action:'withdraw',
      observedDate:first.submittedDate,sourceReference:'Carrier portal',reason:'Carrier reports this submission withdrawn'});
    const withdrawn=await stale(answered.snapshotSha256);
    const old=work(withdrawn).submissions[0];
    assert.deepEqual([work(withdrawn).nextAction,old.nextAction,old.status,old.lifecycle[0].sha256,old.approvedCents,old.openRequests.length],
      ['on_hold_withdrawn','on_hold_withdrawn','withdrawn',held.sha256,'0',1]);
    await f.revise('Updated work for the next edition');
    assert.equal(work(await preview()).nextAction,'prepare_new_edition');
    const second=await f.recordApprovedSubmission();
    const pending=work(await preview());
    assert.deepEqual(pending.submissions.map((s:{approvedCents:string|null})=>s.approvedCents),['0',null]);
    const revised=await decision(first,'partial_approval','12000','Later clarification on original submission');
    const newResponse=await decision(second,'partial_approval','6000');
    const complete=await preview(),workflow=work(complete);
    assert.equal(workflow.nextAction,'review_determination');
    assert.deepEqual(workflow.editions.map((e:{revision:number;sourceChanged:boolean})=>[e.revision,e.sourceChanged]),[[1,true],[2,false]]);
    assert.deepEqual(workflow.submissions.map((s:{id:string;approvedCents:string;nextAction:string})=>[s.id,s.approvedCents,s.nextAction]),
      [[first.id,'12000','on_hold_withdrawn'],[second.id,'6000','review_determination']]);
    assert.deepEqual(workflow.submissions[0].determinations.map((e:{sha256:string})=>e.sha256),[partial.sha256,denial.sha256,revised.sha256]);
    assert.equal(workflow.submissions[1].latestDetermination.sha256,newResponse.sha256);
    assert.equal(complete.report.supplements.requestedCents,'21000');
    assert.ok(!('approvedCents' in workflow)&&!('approvedCents' in complete.report.supplements));
    assert.ok(!('workflow' in complete.report.supplements.items.find((item:{id:string})=>item.id===sister.id)));
    assert.equal((await download(complete.snapshotSha256,'writer',foreign.id)).statusCode,409);
    assert.deepEqual(await audit(),[]);
    const file=await download(complete.snapshotSha256);
    assert.equal(file.statusCode,200,file.body);
    const digest=createHash('sha256').update(file.rawPayload).digest('hex'),out=file.json();
    assert.deepEqual(out.report,complete.report);
    const exported=work(out).submissions.find((s:{id:string})=>s.id===first.id);
    assert.deepEqual(exported.openRequests.map((e:{id:string;sha256:string;note:string})=>[e.id,e.sha256,e.note]),
      [[undated.id,undated.sha256,'Send photos']]);
    assert.deepEqual(exported.correspondence.map((e:{id:string;note:string;requestId:string|null})=>[e.id,e.note,e.requestId]),
      [[undated.id,'Send photos',null],[due.id,'Provide estimate',null],[reply.id,'Shared estimate',due.id]]);
    assert.deepEqual([out.snapshotSha256,file.headers['x-snapshot-sha256'],file.headers['x-content-sha256'],file.headers['x-export-id']],
      [complete.snapshotSha256,complete.snapshotSha256,digest,out.exportId]);
    assert.deepEqual(await audit(),[{export_id:out.exportId,member_id:f.writer.subject,claim_id:claim.id,snapshot_sha256:complete.snapshotSha256,
      sha256:digest,bytes:String(file.rawPayload.length)}]);
    assert.deepEqual(await effects(),beforeEffects);
  } finally {await f.close();}
});
