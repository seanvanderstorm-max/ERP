import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {claimCommand} from '../src/claims/service.js';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('multiple mortgage and joint checks retain exact independent release histories while collections and cash stay separate',async()=>{
  const f=await manualClaimFixture({collections:true});
  try {
    const base='/held-checks';
    const visible=await f.get(base,'reader');
    assert.equal(visible.statusCode,200,visible.body);
    const empty=visible.json();
    assert.deepEqual([empty.items,empty.nextCursor,empty.financialEffect],[[],null,'none']);
    assert.equal((await f.get(base,'reviewer')).statusCode,403);
    const foreign=await f.get(base,'offsite');
    assert.ok([403,404].includes(foreign.statusCode),foreign.body);
    const before=await collectionObservationsManifest(f.db.pool,f.writer);
    const counts=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_postings,
      (SELECT count(*) FROM roof_ops.bank_preparation_record) bank_deposits,(SELECT count(*) FROM roof_ops.billing_record) ar,
      (SELECT count(*) FROM roof_ops.ar_shadow_journal) ar_postings,(SELECT count(*) FROM roof_ops.claim_collection_observation) observations`)).rows[0]);
    const financialBefore=await counts();
    const register={claimSha256:empty.claimSha256,kind:'mortgage_held',checkReference:'mtg  1001',holder:'Fixture mortgage servicer',
      sourceReference:'Hand-entered lender advice',checkDate:f.day,faceCents:'999999999999999'};
    for(const faceCents of ['0','-1','1.05','01','1000000000000000',null]){
      const err=await f.post(base,{...register,faceCents});
      assert.equal(err.statusCode,400,err.body);
    }
    const key=randomUUID();
    assert.equal((await f.post(base,register,randomUUID(),'reader')).statusCode,403);
    assert.equal((await f.post(base,{...register,claimSha256:'f'.repeat(64)})).statusCode,409);
    const res=await f.post(base,register,key);
    assert.equal(res.statusCode,201,res.body);
    const original=res.json().event;
    assert.deepEqual([original.action,original.status,original.release,original.releasedCents,original.remainingCents],
      ['register','held',null,'0',register.faceCents]);
    const exactRetry=await f.post(base,register,key);
    assert.equal(exactRetry.statusCode,200,exactRetry.body);
    assert.deepEqual(exactRetry.json(),{event:original,replayed:true});
    assert.equal((await f.post(base,{...register,holder:'Different holder'},key)).statusCode,409);
    const duplicate=await f.post(base,{...register,kind:'joint_check',checkReference:'  MTG 1001  '});
    assert.equal(duplicate.statusCode,409,duplicate.body);
    const separateClaim=(await claimCommand(f.db.pool,f.writer,'create',{
      jobId:f.job.id,jobRevision:f.job.revision,data:{...f.claimData,claimReference:'SEPARATE-MORTGAGE-CLAIM'}
    },randomUUID())).result.record;
    const separatePath='/v1/claims/'+separateClaim.id+base;
    const separateState=await f.app.inject({url:separatePath,headers:{authorization:'reader'}});
    assert.equal(separateState.statusCode,200,separateState.body);
    const privateCheck=await f.app.inject({url:separatePath+'/'+original.checkId,headers:{authorization:'reader'}});
    assert.equal(privateCheck.statusCode,404,privateCheck.body);
    const separateRegistration=await f.app.inject({method:'POST',url:separatePath,headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{...register,claimSha256:separateState.json().claimSha256}});
    assert.equal(separateRegistration.statusCode,201,separateRegistration.body);
    const secondRes=await f.post(base,{...register,kind:'joint_check',checkReference:'JNT-2',faceCents:'10'});
    assert.equal(secondRes.statusCode,201,secondRes.body);
    const second=secondRes.json().event;
    const path=(id:string)=>base+'/'+id;
    const release=(previous:{revision:number;sha256:string},releaseReference:string,amountCents:string)=>({
      expectedRevision:previous.revision,expectedSha256:previous.sha256,claimSha256:empty.claimSha256,
      releaseReference,sourceReference:'Lender draw confirmation',releaseDate:f.day,amountCents
    });
    const firstPath=path(original.checkId),secondPath=path(second.checkId);
    const draws=firstPath+'/releases';
    const firstDraw=release(original,'draw  01','999999999999990');
    assert.equal((await f.post(draws,{...firstDraw,amountCents:'0'})).statusCode,400);
    assert.equal((await f.post(draws,{...firstDraw,releaseDate:'1990-01-01'})).statusCode,400);
    assert.equal((await f.post(draws,firstDraw,randomUUID(),'reviewer')).statusCode,403);
    const partialKey=randomUUID(),partialRes=await f.post(draws,firstDraw,partialKey);
    assert.equal(partialRes.statusCode,201,partialRes.body);
    const partial=partialRes.json().event;
    assert.deepEqual([partial.action,partial.status,partial.previousSha256,partial.releasedCents,partial.remainingCents],
      ['release','partially_released',original.sha256,'999999999999990','9']);
    assert.equal(partial.release.amountCents,'999999999999990');
    const duplicateDraw=await f.post(draws,release(partial,'  DRAW 01 ','1'));
    assert.equal(duplicateDraw.statusCode,409,duplicateDraw.body);
    assert.equal((await f.post(draws,release(partial,'EXCESS','10'))).statusCode,409);
    assert.equal((await f.post(draws,release(original,'STALE','1'))).statusCode,409);
    assert.equal((await f.post(draws,{...release(partial,'WRONG-SOURCE','1'),expectedSha256:original.sha256})).statusCode,409);
    const otherRelease=await f.post(secondPath+'/releases',release(second,'DRAW 01','3'));
    assert.equal(otherRelease.statusCode,201,otherRelease.body);
    const joint=otherRelease.json().event;
    assert.deepEqual([joint.kind,joint.releasedCents,joint.remainingCents],['joint_check','3','7']);

    const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const app=createApp({pool,authenticate:async()=>f.writer});
    let final;
    try {
      const contenders=['FINAL-A','FINAL-B'];
      const outcomes=await Promise.all(contenders.map(ref=>app.inject({method:'POST',url:f.url+draws,
        headers:{authorization:'writer','idempotency-key':randomUUID()},payload:release(partial,ref,'9')})));
      assert.deepEqual(outcomes.map(o=>o.statusCode).sort(),[201,409],outcomes.map(o=>o.body).join(' '));
      final=outcomes.find(o=>o.statusCode===201)!.json().event;
    } finally {await app.close();await pool.end();}
    assert.deepEqual([final.status,final.releasedCents,final.remainingCents,final.previousSha256,final.revision],
      ['fully_released',register.faceCents,'0',partial.sha256,3]);
    assert.equal((await f.post(draws,release(final,'ONE-MORE','1'))).statusCode,409);
    const historicalRetry=await f.post(draws,firstDraw,partialKey);
    assert.equal(historicalRetry.statusCode,200,historicalRetry.body);
    assert.deepEqual(historicalRetry.json(),{event:partial,replayed:true});
    assert.equal((await f.post(draws,{...firstDraw,amountCents:'1'},partialKey)).statusCode,409);
    const history=await f.get(firstPath+'/history','reader');
    assert.equal(history.statusCode,200,history.body);
    assert.deepEqual(history.json().items,[final,partial,original]);
    assert.deepEqual((await f.get(firstPath+'/history?beforeRevision=2')).json().items,[original]);
    assert.deepEqual((await f.get(secondPath,'reader')).json().latest,joint);
    const limited=await f.get(base+'?limit=1','reader');
    assert.equal(limited.statusCode,200,limited.body);
    assert.equal(limited.json().items.length,1);
    const next=await f.get(base+'?limit=1&afterId='+limited.json().items[0].checkId,'reader');
    assert.equal(next.statusCode,200,next.body);
    assert.deepEqual([limited.json().items[0].checkId,next.json().items[0].checkId].sort(),[original.checkId,second.checkId].sort());
    assert.notEqual((await collectionObservationsManifest(f.db.pool,f.writer)).sha256,before.sha256);
    assert.deepEqual(await counts(),financialBefore);
  } finally {await f.close();}
});
