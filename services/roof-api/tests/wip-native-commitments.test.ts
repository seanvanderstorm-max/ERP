import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {issuanceCommand,runIssue} from '../src/purchasing/issuance.js';
import {calendarDay} from '../src/supplements/package-submissions.js';
import {historicalNativeWipCommitmentProof,nativeWipCommitments} from '../src/wip/native-commitments.js';
import {setupDatabase} from './helpers/database.js';
import {purchaseIssuanceFixture} from './helpers/purchase-issuance-fixture.js';

test('a prepared purchase order, a simulated authorization and a simulated acknowledgment cannot enter an actual supplier forecast balance',async()=>{
  const db=await setupDatabase();
  try{
    const f=await purchaseIssuanceFixture(db),today=calendarDay(new Date().toISOString(),'America/Chicago');
    const list=(cutoff=today,now=f.authorizer)=>withScope(db.pool,now,c=>nativeWipCommitments(c,now,f.job,cutoff),true);
    assert.deepEqual((await list()).items,[]);
    const issue=(await f.authorize()).result.issue;
    assert.deepEqual((await list('2000-01-01')).items,[]);
    const [authorized]=(await list()).items;assert.ok(authorized);
    assert.deepEqual([authorized.commitmentDate,authorized.status,authorized.eligibleForForecast,authorized.remainingCents],[today,'authorized',false,null]);
    assert.equal(authorized.committedCents,issue.payload.document.lines[0].costCents);
    await issuanceCommand(db.pool,f.authorizer,f.options,'enqueue',issue.id,1,{reason:'Send to isolated simulator'},'wip-simulation');
    await runIssue(db.pool,f.worker,f.options,issue.id);
    const [ack]=(await list()).items;assert.ok(ack);
    assert.deepEqual([ack.status,ack.provenance,ack.eligibleForForecast,ack.remainingCents],['acknowledged','synthetic_supplier',false,null]);
    assert.equal(ack.economicKey,authorized.economicKey);assert.notEqual(ack.sha256,authorized.sha256);
    assert.deepEqual(await withScope(db.pool,f.authorizer,c=>historicalNativeWipCommitmentProof(c,f.job,authorized),true),{source:authorized,privateProof:false});
    const limited={...f.authorizer,grants:f.authorizer.grants.filter(g=>g!=='purchasing:read')};
    assert.deepEqual(await list(today,limited),{scope:'restricted',items:[]});
    const app=createApp({pool:db.pool,authenticate:async t=>t==='limited'?limited:f.authorizer});
    try{
      const get=(url:string,token='full')=>app.inject({url,headers:{authorization:token}});
      const exact=await get(authorized.apiPath);assert.equal(exact.statusCode,200,exact.body);assert.deepEqual(exact.json().source,authorized);
      assert.equal(exact.json().evidence.orderTotalCents,issue.payload.document.totalCents);assert.equal(exact.json().evidence.simulatorReceipt,null);
      const later=await get(ack.apiPath);assert.equal(later.json().evidence.simulatorReceipt.status,'acknowledged');
      assert.equal((await get(ack.apiPath,'limited')).statusCode,403);
      assert.equal((await get(ack.apiPath.replace(f.job.id,randomUUID()))).statusCode,404);
    }finally{await app.close();}
  }finally{await db.close();}
});
