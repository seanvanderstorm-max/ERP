import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposalHash} from '../src/proposals/presentation.js';
import {wipFixture} from './helpers/wip-review-fixture.js';
test('controller pack reproduces approved source and review digests and flags superseded measurements',async()=>{
  const f=await wipFixture();
  try{
    const url=f.url+'export?cutoff='+f.day;
    assert.equal((await f.app.inject({url,headers:{authorization:'restricted'}})).statusCode,403);
    assert.equal((await f.app.inject({url})).statusCode,404);
    await f.approve('forecast',f.forecastInput());
    await f.approve('measurement',f.measurementInput);
    const bill=await f.approve('billing',f.billingInput);
    const r=await f.app.inject({url});
    assert.equal(r.statusCode,200,r.body);
    const p=r.json();assert.equal(proposalHash(p.report),p.sha256);
    assert.deepEqual(p.report.exceptions,[]);assert.equal(p.report.accepted.length,3);
    assert.equal(p.report.latest.billing.sha256,bill.sha256);assert.equal(p.report.postingAuthorized,false);
    assert.ok(p.report.accepted.every((e:any)=>e.preparedBy!==e.actor&&e.submission.actor!==e.actor));
    await f.approve('forecast',f.forecastInput(String(f.net)));const updated=(await f.app.inject({url})).json();
    assert.deepEqual(updated.report.exceptions,['A later forecast awaits remeasurement']);
    assert.equal(updated.report.latest.billing.sha256,bill.sha256);
  }finally{await f.close();}
});
