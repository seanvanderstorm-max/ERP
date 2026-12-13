import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualPackageFixture} from './helpers/manual-package-fixture.js';

test('each reported carrier determination replaces its predecessor and uses the requested cents on the submitted edition',async()=>{
  const f=await manualPackageFixture();
  try {
    const first=await f.recordApprovedSubmission();
    const path=(id:string)=>'/package-submissions/'+id+'/determinations';
    const base=path(first.id);
    const get=async(suffix='')=>{
      const res=await f.getPackage(base+suffix);
      assert.equal(res.statusCode,200,res.body);
      return res.json();
    };
    const post=(body:object,key:string=randomUUID(),actor='writer')=>f.postPackage(base,body,key,actor);
    const financial=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.contract) contracts,(SELECT count(*) FROM roof_ops.contract_version) contract_versions,
      (SELECT count(*) FROM roof_ops.billing_record) billings,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar_journal,
      (SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal`)).rows[0]);
    const before=await financial();
    const baseline=await supplementsManifest(f.db.pool,f.writer);
    assert.ok(!('submissionDeterminations' in baseline));
    const none=await get();
    assert.deepEqual([none.requestedCents,none.latest,none.approvedCents,none.revision,none.submissionSha256],['21000',null,null,0,first.sha256]);
    assert.deepEqual((await get('/history')).items,[]);
    const mismatch=await f.getPackage(path(randomUUID()));
    assert.equal(mismatch.statusCode,404,mismatch.body);
    const hidden=await f.getPackage(base+'/history','offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    type State={revision:number;latest:{sha256:string}|null};
    const command=(state:State,decision:string,approvedCents:string,replacementReason:string|null=null)=>({
      expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,submissionSha256:first.sha256,determinationDate:first.submittedDate,
      sourceReference:'Written carrier determination',reason:'Carrier assessed field scope',decision,approvedCents,replacementReason
    });
    const partial=command(none,'partial_approval','20999');
    assert.equal((await post(partial,randomUUID(),'reader')).statusCode,403);
    for(const [decision,approvedCents] of [['partial_approval','0'],['partial_approval','21000'],['partial_approval','21001'],
      ['full_approval','20999'],['full_approval','21001'],['denial','1'],['partial_approval','1.25'],['partial_approval','01']]){
      const invalid=await post({...partial,decision,approvedCents});
      assert.equal(invalid.statusCode,400,invalid.body);
    }
    assert.equal((await post({...partial,determinationDate:'1999-01-01'})).statusCode,400);
    assert.equal((await post({...partial,replacementReason:'Initial decision'})).statusCode,400);
    const firstKey=randomUUID(),reported=await post(partial,firstKey);
    assert.equal(reported.statusCode,201,reported.body);
    const one=reported.json().event;
    assert.deepEqual([one.submissionSha256,one.editionId,one.editionRevision,one.editionSha256,one.requestedCents,one.approvedCents,one.previousSha256],
      [first.sha256,first.editionId,first.editionRevision,first.editionSha256,'21000','20999',null]);
    const {sha256,...observed}=one;
    assert.equal(sha256,proposalHash(observed));
    assert.equal((await get()).approvedCents,'20999');
    const denial=command(await get(),'denial','0','Carrier withdrew its previous approval');
    assert.equal((await post({...denial,replacementReason:'  '})).statusCode,400);
    const no=await post(denial);
    assert.equal(no.statusCode,201,no.body);
    const two=no.json().event;
    assert.deepEqual([two.decision,two.approvedCents,two.previousSha256],['denial','0',one.sha256]);
    assert.deepEqual([(await get()).approvedCents,(await get()).latest.id],['0',two.id]);
    const retry=await post(partial,firstKey);
    assert.equal(retry.statusCode,200,retry.body);
    assert.deepEqual(retry.json(),{event:one,replayed:true});
    assert.equal((await post({...partial,sourceReference:'Different memo'},firstKey)).statusCode,409);
    assert.equal((await post(partial)).statusCode,409);

    const current=(await f.getPackage('')).json();
    await supplementCommand(f.db.pool,f.writer,'update',{data:{...current.data,requestedCents:'0'}},randomUUID(),current.id,current.revision);
    const zeroSubmission=await f.recordApprovedSubmission();
    const zeroPath=path(zeroSubmission.id),zeroState=(await f.getPackage(zeroPath)).json();
    assert.deepEqual([zeroState.requestedCents,zeroState.approvedCents],['0',null]);
    const zero={...command(zeroState,'full_approval','0'),submissionSha256:zeroSubmission.sha256,determinationDate:zeroSubmission.submittedDate};
    assert.equal((await f.postPackage(zeroPath,{...zero,decision:'partial_approval',approvedCents:'1'})).statusCode,400);
    const zeroFull=await f.postPackage(zeroPath,zero);
    assert.equal(zeroFull.statusCode,201,zeroFull.body);
    assert.deepEqual([zeroFull.json().event.decision,zeroFull.json().event.approvedCents],['full_approval','0']);
    const zeroDenied=await f.postPackage(zeroPath,{...zero,decision:'denial',expectedRevision:1,expectedSha256:zeroFull.json().event.sha256,
      replacementReason:'Carrier clarified its zero-dollar determination'});
    assert.equal(zeroDenied.statusCode,201,zeroDenied.body);
    assert.deepEqual([(await f.getPackage(zeroPath)).json().approvedCents,(await get()).requestedCents],['0','21000']);
    const full=command(await get(),'full_approval','21000','Original scope approved after carrier reconsideration');
    const fullResult=await post(full);
    assert.equal(fullResult.statusCode,201,fullResult.body);
    const three=fullResult.json().event;
    assert.deepEqual([three.editionSha256,three.previousSha256,three.approvedCents],[first.editionSha256,two.sha256,'21000']);

    const latest=await get();
    const contenders=[{actor:'writer',body:command(latest,'partial_approval','17000','Updated report from adjuster')},
      {actor:'reviewer',body:command(latest,'partial_approval','13501','Second report from adjuster')}];
    const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const workers=createApp({pool,authenticate:async token=>token==='reviewer'?f.reviewer:f.writer});
    let winning;
    try {
      const attempts=await Promise.all(contenders.map(({actor,body})=>workers.inject({url:f.path+base,method:'POST',payload:body,
        headers:{authorization:actor,'idempotency-key':randomUUID()}})));
      assert.deepEqual(attempts.map(o=>o.statusCode).sort(),[201,409],attempts.map(o=>o.body).join(' '));
      winning=attempts.find(o=>o.statusCode===201)!.json().event;
    } finally {await workers.close();await pool.end();}
    assert.ok(['17000','13501'].includes(winning.approvedCents));
    assert.deepEqual([winning.previousSha256,winning.revision,(await get()).approvedCents],[three.sha256,4,winning.approvedCents]);
    assert.deepEqual((await get('/history')).items,[winning,three,two,one]);
    assert.deepEqual((await get('/history?beforeRevision=3')).items,[two,one]);
    assert.deepEqual((await post(partial,firstKey)).json(),{event:one,replayed:true});
    const retained=await supplementsManifest(f.db.pool,f.writer);
    assert.notEqual(baseline.sha256,retained.sha256);
    assert.ok('submissionDeterminations' in retained&&Array.isArray(retained.submissionDeterminations)&&retained.submissionDeterminations.length===6);
    assert.equal((await f.getPackage('')).json().data.responseCents,null);
    assert.deepEqual(await financial(),before);
  } finally {await f.close();}
});
