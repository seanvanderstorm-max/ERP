import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {validateLifecycleDay} from '../src/supplements/submission-lifecycle.js';
import {manualPackageFixture} from './helpers/manual-package-fixture.js';

test('normal lifecycle records follow the observed timeline while correcting a withdrawal permits a prior local date',()=>{
  const zone='America/Chicago',submitted='2026-11-15',prior='2026-11-18',recorded='2026-11-20T02:00:00Z';
  assert.throws(()=>validateLifecycleDay('reinstate','2026-11-17',submitted,prior,recorded,zone));
  assert.doesNotThrow(()=>validateLifecycleDay('reinstate','2026-11-19',submitted,prior,recorded,zone));
  assert.doesNotThrow(()=>validateLifecycleDay('correct_withdrawal','2026-11-17',submitted,prior,recorded,zone));
  assert.throws(()=>validateLifecycleDay('correct_withdrawal','2026-11-14',submitted,prior,recorded,zone));
  assert.throws(()=>validateLifecycleDay('withdraw','2026-11-20',submitted,prior,recorded,zone));
});

test('observed withdrawal, reinstatement and correction apply only to the selected submission and preserve other carrier observations',async()=>{
  const f=await manualPackageFixture();
  try {
    const submission=await f.recordApprovedSubmission();
    const root='/package-submissions/'+submission.id,base=root+'/lifecycle';
    const status=async()=>{
      const response=await f.getPackage(base);
      assert.equal(response.statusCode,200,response.body);
      return response.json();
    };
    const initial=await status();
    assert.deepEqual([initial.submissionId,initial.submissionSha256,initial.status,initial.revision,initial.latest],[submission.id,submission.sha256,'active',0,null]);
    const pins={expectedRevision:0,expectedSha256:null,submissionSha256:submission.sha256};
    const outstanding=await f.postPackage(root+'/correspondence',{...pins,kind:'information_request',observedDate:submission.submittedDate,
      note:'Need an itemized measurement',sourceReference:'Carrier letter',requestId:null,dueDate:null});
    assert.equal(outstanding.statusCode,201,outstanding.body);
    const request=outstanding.json().event;
    const response=await f.postPackage(root+'/determinations',{...pins,decision:'partial_approval',approvedCents:'12345',
      determinationDate:submission.submittedDate,sourceReference:'Carrier portal',reason:'Reviewed prior measurements',replacementReason:null});
    assert.equal(response.statusCode,201,response.body);
    const determination=response.json().event;
    await f.revise('Revision creates a separate upcoming submission');
    const sibling=await f.recordApprovedSubmission();
    const siblingPath='/package-submissions/'+sibling.id+'/lifecycle';
    const siblingBefore=(await f.getPackage(siblingPath)).json();
    const reads=async()=>{
      const money=await f.getPackage(root+'/determinations');
      assert.equal(money.statusCode,200,money.body);
      const open=await f.getPackage(root+'/correspondence/open-requests');
      assert.equal(open.statusCode,200,open.body);
      assert.deepEqual([money.json().latest,money.json().approvedCents,open.json().items],[determination,'12345',[request]]);
    };
    const effects=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.contract) contracts,(SELECT count(*) FROM roof_ops.contract_version) revisions,
      (SELECT count(*) FROM roof_ops.billing_record) billing,(SELECT count(*) FROM roof_ops.cash_record) cash,
      (SELECT count(*) FROM roof_ops.shadow_journal) journals,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,
      (SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal,(SELECT count(*) FROM roof_ops.delivery_outbox) outbox`)).rows[0]);
    const before=await effects();
    const legacy=await supplementsManifest(f.db.pool,f.writer);
    assert.ok(!('submissionLifecycle' in legacy));
    const action=(state:{revision:number;latest:{sha256:string}|null},event:string,reason:string)=>({
      action:event,expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,submissionSha256:submission.sha256,
      observedDate:submission.submittedDate,sourceReference:'Manual carrier observation',reason
    });
    const send=(body:object,key:string=randomUUID(),actor='writer')=>f.postPackage(base,body,key,actor);
    const withdrawn=action(initial,'withdraw','Carrier advised withdrawal');
    assert.equal((await send(action(initial,'reinstate','No withdrawal recorded'))).statusCode,409);
    assert.equal((await send(action(initial,'correct_withdrawal','No prior withdrawal'))).statusCode,409);
    assert.equal((await send({...withdrawn,submissionSha256:sibling.sha256})).statusCode,409);
    assert.equal((await send({...withdrawn,observedDate:'1999-01-01'})).statusCode,400);
    assert.equal((await send({...withdrawn,observedDate:'2999-01-01'})).statusCode,400);
    assert.equal((await send({...withdrawn,reason:'  '})).statusCode,400);
    assert.equal((await send(withdrawn,randomUUID(),'reader')).statusCode,403);
    const hidden=await f.getPackage(base+'/history','offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const api=createApp({pool,authenticate:async token=>token==='reviewer'?f.reviewer:f.writer});
    const candidates=[{actor:'writer',key:randomUUID(),body:withdrawn},
      {actor:'reviewer',key:randomUUID(),body:{...withdrawn,sourceReference:'Carrier letter confirming withdrawal'}}];
    let successIndex=0,one;
    try {
      const results=await Promise.all(candidates.map(({actor,key,body})=>api.inject({url:f.path+base,method:'POST',payload:body,
        headers:{authorization:actor,'idempotency-key':key}})));
      assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409],results.map(r=>r.body).join(' '));
      successIndex=results.findIndex(r=>r.statusCode===201);
      one=results[successIndex]!.json().event;
    } finally {await api.close();await pool.end();}
    const winner=candidates[successIndex]!;
    assert.deepEqual([one.action,one.previousStatus,one.status,one.revision,one.previousSha256,one.submissionSha256],
      ['withdraw','active','withdrawn',1,null,submission.sha256]);
    const held=await status();
    assert.deepEqual([held.status,held.latest.sha256],['withdrawn',one.sha256]);
    const replay=await send(winner.body,winner.key,winner.actor);
    assert.equal(replay.statusCode,200,replay.body);
    assert.deepEqual(replay.json(),{event:one,replayed:true});
    assert.equal((await send({...winner.body,reason:'Reusing a key'},winner.key,winner.actor)).statusCode,409);
    assert.equal((await send(action(held,'withdraw','Repeat notice'))).statusCode,409);
    assert.deepEqual((await f.getPackage(siblingPath)).json(),siblingBefore);
    await reads();
    const reinstated=await send(action(held,'reinstate','Carrier reopened the original submission'));
    assert.equal(reinstated.statusCode,201,reinstated.body);
    const two=reinstated.json().event;
    assert.deepEqual([two.previousStatus,two.status,two.previousSha256],['withdrawn','active',one.sha256]);
    const active=await status();
    assert.equal((await send(action(active,'reinstate','Duplicate reinstatement'))).statusCode,409);
    const secondWithdrawal=await send(action(active,'withdraw','Carrier screen indicated withdrawn again'));
    assert.equal(secondWithdrawal.statusCode,201,secondWithdrawal.body);
    const three=secondWithdrawal.json().event;
    const correction=await send(action(await status(),'correct_withdrawal','Carrier clarified the original record was active'));
    assert.equal(correction.statusCode,201,correction.body);
    const four=correction.json().event,{sha256,...facts}=four;
    assert.equal(sha256,proposalHash(facts));
    assert.deepEqual([four.action,four.previousSha256,four.status],['correct_withdrawal',three.sha256,'active']);
    assert.deepEqual((await f.getPackage(base+'/history')).json().items,[four,three,two,one]);
    assert.deepEqual((await f.getPackage(base+'/history?beforeRevision=3')).json().items,[two,one]);
    assert.deepEqual((await f.getPackage(siblingPath)).json(),siblingBefore);
    await reads();
    const retained=await supplementsManifest(f.db.pool,f.writer);
    assert.notEqual(retained.sha256,legacy.sha256);
    assert.ok('submissionLifecycle' in retained&&Array.isArray(retained.submissionLifecycle)&&retained.submissionLifecycle.length===4);
    const member=winner.actor==='writer'?f.writer:f.reviewer;
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:write') WHERE id=$1",[member.subject]);
    assert.equal((await send(winner.body,winner.key,winner.actor)).statusCode,403);
    assert.deepEqual(await effects(),before);
  } finally {await f.close();}
});
