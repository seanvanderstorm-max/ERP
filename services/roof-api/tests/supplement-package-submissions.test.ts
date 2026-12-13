import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {validateSubmissionDay} from '../src/supplements/package-submissions.js';
import {manualPackageFixture} from './helpers/manual-package-fixture.js';

test('a late-evening Chicago submission uses the local approval and recording dates across UTC midnight',()=>{
  const loss='2026-11-01',approval='2026-11-20T01:15:00.000Z',recorded='2026-11-20T02:00:00.000Z';
  assert.doesNotThrow(()=>validateSubmissionDay('2026-11-19',loss,approval,recorded,'America/Chicago'));
  assert.throws(()=>validateSubmissionDay('2026-11-20',loss,approval,recorded,'America/Chicago'));
  assert.throws(()=>validateSubmissionDay('2026-11-19',loss,approval,recorded,'UTC'));
  assert.doesNotThrow(()=>validateSubmissionDay('2026-11-20',loss,approval,recorded,'UTC'));
});

test('staff can record one outside submission per current approved edition without sending or posting a payment',async()=>{
  const f=await manualPackageFixture();
  try {
    const route='/package-submissions';
    const send=(payload:object,key:string=randomUUID(),actor='writer')=>f.postPackage(route,payload,key,actor);
    const counts=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.delivery_outbox) outbox,(SELECT count(*) FROM roof_ops.synthetic_delivery_effect) sent,
      (SELECT count(*) FROM roof_ops.delivery) deliveries,(SELECT count(*) FROM roof_ops.billing_record) billing,
      (SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,
      (SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal`)).rows[0]);
    const beforeCounts=await counts();
    const initial=await f.getPackage(route);
    assert.equal(initial.statusCode,200,initial.body);
    assert.deepEqual([initial.json().items,initial.json().currentEdition,initial.json().currentReview],[[],null,null]);
    const first=await f.prepare();
    const unknown={id:randomUUID(),sha256:'a'.repeat(64),createdAt:new Date().toISOString()};
    const notReviewed=await send(f.submission(first,unknown));
    assert.equal(notReviewed.statusCode,409,notReviewed.body);
    const returned=await f.review(first,'return');
    const notApproved=await send(f.submission(first,returned));
    assert.equal(notApproved.statusCode,409,notApproved.body);
    await f.revise('Verified flashing quantity');
    const second=await f.prepare(),outdated=await f.review(second,'approve');
    await f.revise('Corrected labor before sending');
    const stale=await send(f.submission(second,outdated));
    assert.equal(stale.statusCode,409,stale.body);
    const edition=await f.prepare(),approval=await f.review(edition,'approve');
    const body=f.submission(edition,approval);
    const current=await f.getPackage(route);
    assert.deepEqual([current.json().currentEdition.sha256,current.json().currentReview.sha256],[edition.sha256,approval.sha256]);
    const hidden=await f.getPackage(route,'offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    assert.equal((await send(body,randomUUID(),'reader')).statusCode,403);
    const wrongReview=await send({...body,reviewId:outdated.id,reviewSha256:outdated.sha256});
    assert.equal(wrongReview.statusCode,409,wrongReview.body);
    for(const mutation of [{submissionReference:' '},{sourceReference:''},{recipient:''},{channel:'fax-not-listed'},{submittedDate:'2999-01-01'},
      {submittedDate:'2026-02-30'},{submissionReference:'a'.repeat(121)},{timeZone:'Forged/Time_Zone'}]){
      const invalid=await send({...body,...mutation});
      assert.equal(invalid.statusCode,400,invalid.body);
    }
    const oldDate=await send({...body,submittedDate:'1999-01-01'});
    assert.equal(oldDate.statusCode,400,oldDate.body);
    const beforeManifest=await supplementsManifest(f.db.pool,f.writer);
    const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const app=createApp({pool,authenticate:async token=>token==='reviewer'?f.reviewer:f.writer});
    const contenders=[{actor:'writer',key:randomUUID(),payload:body},
      {actor:'reviewer',key:randomUUID(),payload:{...body,submissionReference:'REFERENCE-FROM-REVIEWER'}}];
    let successful=0,recorded;
    try {
      const responses=await Promise.all(contenders.map(({actor,key,payload})=>app.inject({method:'POST',url:f.path+route,payload,
        headers:{authorization:actor,'idempotency-key':key}})));
      assert.deepEqual(responses.map(r=>r.statusCode).sort(),[201,409],responses.map(r=>r.body).join(' '));
      successful=responses.findIndex(r=>r.statusCode===201);
      recorded=responses[successful]!.json().event;
    } finally {await app.close();await pool.end();}
    const saved=contenders[successful]!;
    for(const [key,value] of Object.entries(saved.payload))assert.equal(recorded[key],value,key);
    assert.equal(recorded.timeZone,'UTC');
    assert.deepEqual([recorded.supplementId,recorded.claimId,recorded.jobId,recorded.previousSha256,recorded.revision,recorded.actor],
      [f.supplement.id,f.claim.id,f.job.id,null,1,saved.actor==='writer'?f.writer.subject:f.reviewer.subject]);
    const {sha256,...facts}=recorded;
    assert.equal(sha256,proposalHash(facts));
    assert.equal((await send(saved.payload)).statusCode,409);
    assert.equal((await send({...saved.payload,sourceReference:'Different entry'},saved.key,saved.actor)).statusCode,409);
    const replay=await send(saved.payload,saved.key,saved.actor);
    assert.equal(replay.statusCode,200,replay.body);
    assert.deepEqual(replay.json(),{event:recorded,replayed:true});
    assert.equal((await f.getPackage('')).json().data.status,'draft');
    const detail=(await f.getPackage(route+'/'+recorded.id)).json();
    assert.deepEqual([detail.event,detail.superseded,detail.currentSourceSha256],[recorded,false,edition.sourceSha256]);
    await f.revise('Further carrier-requested information');
    const newer=await f.prepare(),laterApproval=await f.review(newer,'approve');
    const next=await send(f.submission(newer,laterApproval));
    assert.equal(next.statusCode,201,next.body);
    const latest=next.json().event;
    assert.deepEqual([latest.revision,latest.previousSha256],[2,recorded.sha256]);
    assert.deepEqual((await send(saved.payload,saved.key,saved.actor)).json(),{event:recorded,replayed:true});
    const history=(await f.getPackage(route)).json();
    assert.deepEqual(history.items.map((i:{sha256:string;superseded:boolean})=>[i.sha256,i.superseded]),[[latest.sha256,false],[recorded.sha256,true]]);
    assert.deepEqual((await f.getPackage(route+'?beforeRevision=2')).json().items,[history.items[1]]);
    const retained=await supplementsManifest(f.db.pool,f.writer);
    assert.notEqual(retained.sha256,beforeManifest.sha256);
    assert.ok('packageSubmissions' in retained&&Array.isArray(retained.packageSubmissions)&&retained.packageSubmissions.length===2);
    assert.deepEqual(await counts(),beforeCounts);
  } finally {await f.close();}
});
