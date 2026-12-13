import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {provisionMembership} from '../scripts/provision-identity.js';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

type Edition={id:string;revision:number;sha256:string;sourceSha256:string;actor:string};
const review=(edition:Edition,decision:'approve'|'return',reason:string)=>({editionId:edition.id,editionRevision:edition.revision,
  editionSha256:edition.sha256,sourceSha256:edition.sourceSha256,decision,reason});

test('independent reviewers decide exact current supplement editions and preserve earlier decisions after edits',async()=>{
  const f=await manualClaimFixture();
  try {
    const data={title:'Ridge labor',reference:'',description:'Replace damaged ridge',requestedCents:'21000',responseCents:null,
      observedDate:'',status:'draft',notes:''};
    const supplement=(await supplementCommand(f.db.pool,f.writer,'create',{claimId:f.claim.id,claimRevision:1,data},randomUUID())).result.record;
    const path='/v1/supplements/'+supplement.id,editions=path+'/package-editions',reviews=path+'/package-reviews';
    const get=(url:string,actor='reader')=>f.app.inject({url,headers:{authorization:actor}});
    const post=(url:string,payload:object,key:string=randomUUID(),actor='reviewer')=>f.app.inject({method:'POST',url,payload,
      headers:{authorization:actor,'idempotency-key':key}});
    const saveEdition=async(previous:Edition|null):Promise<Edition>=>{
      const preview=await get(path+'/package-preview');
      assert.equal(preview.statusCode,200,preview.body);
      const prepared=await post(editions,{expectedRevision:previous?.revision??0,expectedSha256:previous?.sha256??null,
        sourceSha256:preview.json().sourceSha256,note:'Package for independent review'},randomUUID(),'writer');
      assert.equal(prepared.statusCode,201,prepared.body);
      return prepared.json().edition;
    };
    const reviseSupplement=(expected:number,description:string)=>supplementCommand(f.db.pool,f.writer,'update',
      {data:{...data,description}},randomUUID(),supplement.id,expected);
    const finance=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.billing_record) billing,(SELECT count(*) FROM roof_ops.cash_record) cash,
      (SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,
      (SELECT count(*) FROM roof_ops.contract) contracts`)).rows[0]);
    const financialBefore=await finance();
    const empty=await get(reviews);
    assert.equal(empty.statusCode,200,empty.body);
    assert.deepEqual([empty.json().revision,empty.json().currentEdition,empty.json().items],[0,null,[]]);
    const first=await saveEdition(null);
    const firstDetail=editions+'/1/review';
    const awaitingReview=await get(firstDetail);
    assert.deepEqual([awaitingReview.json().decision,awaitingReview.json().superseded],[null,false]);
    const rejected=review(first,'return','Add the measured ridge length');
    assert.equal((await post(reviews,rejected,randomUUID(),'writer')).statusCode,403);
    assert.equal((await post(reviews,rejected,randomUUID(),'reader')).statusCode,403);
    const hidden=await get(firstDetail,'offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    assert.equal((await post(reviews,{...rejected,reason:'   '})).statusCode,400);
    assert.equal((await post(reviews,{...rejected,editionSha256:'f'.repeat(64)})).statusCode,409);
    const before=await supplementsManifest(f.db.pool,f.writer);
    const key=randomUUID(),sent=await post(reviews,rejected,key);
    assert.equal(sent.statusCode,201,sent.body);
    const returned=sent.json().event;
    assert.deepEqual([returned.decision,returned.reason,returned.preparedBy,returned.actor,returned.revision,returned.previousSha256,
      returned.editionSha256,returned.sourceSha256],['return',rejected.reason,f.writer.subject,f.reviewer.subject,1,null,first.sha256,first.sourceSha256]);
    const {sha256,...fields}=returned;
    assert.equal(proposalHash(fields),sha256);
    const after=await supplementsManifest(f.db.pool,f.writer);
    assert.notEqual(before.sha256,after.sha256);
    assert.ok('packageReviews' in after&&Array.isArray(after.packageReviews)&&after.packageReviews.length===1);
    assert.equal((await post(reviews,{...rejected,decision:'approve'},key)).statusCode,409);
    assert.equal((await post(reviews,review(first,'approve','Changed my mind'))).statusCode,409);
    const exact=await post(reviews,rejected,key);
    assert.equal(exact.statusCode,200,exact.body);
    assert.deepEqual(exact.json(),{event:returned,replayed:true});

    await reviseSupplement(1,'Ridge length measured');
    const stale=await saveEdition(first);
    await reviseSupplement(2,'Corrected ridge measurement');
    const staleAttempt=await post(reviews,review(stale,'approve','Checked length'));
    assert.equal(staleAttempt.statusCode,409,staleAttempt.body);
    assert.deepEqual((await get(editions+'/2/review')).json().decision,null);
    const third=await saveEdition(stale),accepted=await post(reviews,review(third,'approve','Ridge measurements match'));
    assert.equal(accepted.statusCode,201,accepted.body);
    const approved=accepted.json().event;
    assert.deepEqual([approved.decision,approved.revision,approved.previousSha256,approved.editionRevision,approved.editionId],
      ['approve',2,returned.sha256,3,third.id]);
    const original=(await get(firstDetail)).json();
    assert.deepEqual([original.decision,original.superseded],[returned,true]);
    assert.deepEqual((await post(reviews,rejected,key)).json(),{event:returned,replayed:true});

    await reviseSupplement(3,'Updated labor quantity');
    const fourth=await saveEdition(third);
    const additional=await provisionMembership(f.db.owner,{issuer:'https://manual-claim.example.test',subject:'second-reviewer',tenantId:f.writer.tenantId,
      entityId:f.writer.entityId,branchIds:[...f.writer.branchIds],grants:[...f.writer.grants],operator:'fixture',reason:'Concurrent independent review'});
    const otherReviewer={...f.writer,subject:additional.id};
    const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const workers=createApp({pool,authenticate:async token=>token==='reviewer'?f.reviewer:otherReviewer});
    let winner;
    try {
      const requests=[{actor:'reviewer',body:review(fourth,'approve','Verified updated quantity')},
        {actor:'other',body:review(fourth,'return','Confirm labor quantity once more')}];
      const pair=await Promise.all(requests.map(({actor,body})=>workers.inject({method:'POST',url:reviews,payload:body,
        headers:{authorization:actor,'idempotency-key':randomUUID()}})));
      assert.deepEqual(pair.map(r=>r.statusCode).sort(),[201,409],pair.map(r=>r.body).join(' '));
      winner=pair.find(r=>r.statusCode===201)!.json().event;
    } finally {await workers.close();await pool.end();}
    assert.deepEqual([winner.revision,winner.previousSha256,winner.editionSha256],[3,approved.sha256,fourth.sha256]);
    const history=(await get(reviews)).json();
    assert.deepEqual(history.items.map((row:{sha256:string;superseded:boolean})=>[row.sha256,row.superseded]),
      [[winner.sha256,false],[approved.sha256,true],[returned.sha256,true]]);
    assert.deepEqual((await get(reviews+'?beforeRevision=2')).json().items,[history.items[2]]);
    assert.deepEqual((await get(editions+'/4/review')).json().decision,winner);
    const manifest=await supplementsManifest(f.db.pool,f.writer);
    assert.ok('packageReviews' in manifest&&Array.isArray(manifest.packageReviews)&&manifest.packageReviews.length===3);
    assert.deepEqual(await supplementsManifest(f.db.pool,f.writer),manifest);
    assert.deepEqual(await finance(),financialBefore);
  } finally {await f.close();}
});
