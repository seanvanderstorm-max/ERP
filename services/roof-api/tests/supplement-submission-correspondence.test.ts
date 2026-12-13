import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {manualPackageFixture} from './helpers/manual-package-fixture.js';

test('acknowledgments and evidence requests stay with the original submission and each reply closes exactly its selected request',async()=>{
  const f=await manualPackageFixture();
  try {
    const first=await f.recordApprovedSubmission();
    const route=(id:string)=>'/package-submissions/'+id+'/correspondence';
    const path=route(first.id);
    const get=(suffix='',actor='reader')=>f.getPackage(path+suffix,actor);
    const status=async()=>{
      const response=await get();
      assert.equal(response.statusCode,200,response.body);
      return response.json();
    };
    const open=async()=>{
      const response=await get('/open-requests');
      assert.equal(response.statusCode,200,response.body);
      return response.json().items;
    };
    const none=await status();
    assert.deepEqual([none.submissionId,none.submissionSha256,none.revision,none.latestSha256,none.openCount],[first.id,first.sha256,0,null,0]);
    assert.deepEqual(await open(),[]);
    assert.deepEqual((await get('/history')).json().items,[]);
    const missing=await f.getPackage(route(randomUUID()));
    assert.equal(missing.statusCode,404,missing.body);
    const baseline=await supplementsManifest(f.db.pool,f.writer);
    assert.ok(!('submissionCorrespondence' in baseline));
    const counts=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.delivery_outbox) outbox,(SELECT count(*) FROM roof_ops.synthetic_delivery_effect) sent,
      (SELECT count(*) FROM roof_ops.billing_record) billing,(SELECT count(*) FROM roof_ops.cash_record) cash,
      (SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,(SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal`)).rows[0]);
    const financialBefore=await counts();
    const command=(state:{revision:number;latestSha256:string|null},kind:string,note:string,requestId:string|null=null,dueDate:string|null=null)=>({
      expectedRevision:state.revision,expectedSha256:state.latestSha256,submissionSha256:first.sha256,kind,note,requestId,dueDate,
      observedDate:first.submittedDate,sourceReference:'Manually reported carrier call'
    });
    const post=(body:object,key:string=randomUUID(),actor='writer')=>f.postPackage(path,body,key,actor);
    const ack=command(none,'acknowledgment','Carrier confirmed receipt');
    const hidden=await get('/history','offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    assert.equal((await post(ack,randomUUID(),'reader')).statusCode,403);
    assert.equal((await post({...ack,dueDate:first.submittedDate})).statusCode,400);
    assert.equal((await post({...ack,observedDate:'1999-01-01'})).statusCode,400);
    assert.equal((await post({...ack,sourceReference:'  '})).statusCode,400);
    const key=randomUUID(),acknowledged=await post(ack,key);
    assert.equal(acknowledged.statusCode,201,acknowledged.body);
    const received=acknowledged.json().event;
    assert.deepEqual([received.kind,received.submissionId,received.submissionSha256,received.previousSha256,received.requestId,received.requestSha256],
      ['acknowledgment',first.id,first.sha256,null,null,null]);
    assert.equal((await status()).openCount,0);
    const firstRequest={...command(await status(),'information_request','Send signed measurements'),sourceReference:'Carrier evidence request M-104'};
    const invalidDue=await post({...firstRequest,dueDate:'1999-01-01'});
    assert.equal(invalidDue.statusCode,400,invalidDue.body);
    const one=await post(firstRequest);
    assert.equal(one.statusCode,201,one.body);
    const measurements=one.json().event;
    assert.equal(measurements.dueDate,null);
    const two=await post({...command(await status(),'information_request','Send roof photographs',null,first.submittedDate),sourceReference:'Carrier evidence request P-106'});
    assert.equal(two.statusCode,201,two.body);
    const photos=two.json().event;
    assert.equal(photos.dueDate,first.submittedDate);
    assert.deepEqual((await open()).map((r:{id:string})=>r.id),[photos.id,measurements.id]);
    assert.deepEqual((await get('/open-requests?beforeRevision='+photos.revision)).json().items,[measurements]);
    assert.equal((await status()).openCount,2);
    await f.revise('Corrected the package after its original submission');
    const later=await f.recordApprovedSubmission();
    const laterPath=route(later.id),laterState=(await f.getPackage(laterPath)).json();
    const wrongThread=await f.postPackage(laterPath,{...command(laterState,'reply','Attached photos',photos.id),
      submissionSha256:later.sha256,observedDate:later.submittedDate});
    assert.equal(wrongThread.statusCode,409,wrongThread.body);
    const pending=await status();
    const reply=command(pending,'reply','Sent signed measurements through the carrier portal',measurements.id);
    assert.equal((await post({...reply,expectedSha256:received.sha256})).statusCode,409);
    const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const app=createApp({pool,authenticate:async token=>token==='reviewer'?f.reviewer:f.writer});
    const candidates=[{actor:'writer',key:randomUUID(),payload:reply},
      {actor:'reviewer',key:randomUUID(),payload:{...reply,note:'Confirmed portal upload'}}];
    let successful=0,resolved;
    try {
      const results=await Promise.all(candidates.map(({actor,key,payload})=>app.inject({url:f.path+path,method:'POST',payload,
        headers:{authorization:actor,'idempotency-key':key}})));
      assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409],results.map(r=>r.body).join(' '));
      successful=results.findIndex(r=>r.statusCode===201);
      resolved=results[successful]!.json().event;
    } finally {await app.close();await pool.end();}
    assert.deepEqual([resolved.requestId,resolved.requestSha256,resolved.previousSha256,resolved.submissionSha256],
      [measurements.id,measurements.sha256,photos.sha256,first.sha256]);
    assert.deepEqual([resolved.requestRevision,resolved.requestReference],[measurements.revision,measurements.sourceReference]);
    assert.deepEqual(await open(),[photos]);
    const next=await status();
    assert.equal(next.openCount,1);
    const duplicate=await post(command(next,'reply','Duplicate upload report',measurements.id));
    assert.equal(duplicate.statusCode,409,duplicate.body);
    const won=candidates[successful]!;
    const replay=await post(won.payload,won.key,won.actor);
    assert.equal(replay.statusCode,200,replay.body);
    assert.deepEqual(replay.json(),{event:resolved,replayed:true});
    const last=await post(command(next,'reply','Sent photographs',photos.id));
    assert.equal(last.statusCode,201,last.body);
    const closed=last.json().event;
    assert.deepEqual([closed.requestId,closed.requestSha256,closed.previousSha256],[photos.id,photos.sha256,resolved.sha256]);
    assert.deepEqual([closed.requestRevision,closed.requestReference],[photos.revision,photos.sourceReference]);
    const {sha256,...facts}=closed;
    assert.equal(sha256,proposalHash(facts));
    assert.deepEqual(await open(),[]);
    assert.equal((await status()).openCount,0);
    assert.deepEqual((await get('/history')).json().items,[closed,resolved,photos,measurements,received]);
    assert.deepEqual((await f.getPackage(laterPath+'/history')).json().items,[]);
    assert.deepEqual((await post(ack,key)).json(),{event:received,replayed:true});
    const retained=await supplementsManifest(f.db.pool,f.writer);
    assert.notEqual(retained.sha256,baseline.sha256);
    assert.ok('submissionCorrespondence' in retained&&Array.isArray(retained.submissionCorrespondence)&&retained.submissionCorrespondence.length===5);
    assert.deepEqual(await counts(),financialBefore);
  } finally {await f.close();}
});
