import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wipFixture} from './helpers/wip-review-fixture.js';
test('WIP forecast pins the contract and clean job proof and requires separate approval',async()=>{
  const f=await wipFixture();
  try{
    const draft=await f.decide('forecast','prepare',f.fields(f.forecastInput()));
    const replay=await draft.retry();assert.equal(replay.statusCode,200);assert.equal(replay.json().replayed,true);
    await f.decide('forecast','submit');await f.decide('forecast','accept',{},'writer',403);
    const e=(await f.decide('forecast','accept',{},'reviewer')).result.event;
    assert.equal(e.result.approvedContractCents,String(f.net));assert.equal(e.proof.scanState,'clean');
    assert.equal(e.result.pendingChanges,'exclude');assert.equal(e.result.postingAuthorized,false);
    await f.decide('forecast','prepare',f.fields(f.forecastInput('0')),'writer',422);
    assert.equal((await f.read('forecast/history')).items.length,3);
  }finally{await f.close();}
});
