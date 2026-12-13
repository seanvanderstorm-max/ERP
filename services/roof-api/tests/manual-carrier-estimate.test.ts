import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimCommand} from '../src/claims/service.js';
import {claimsManifest} from '../src/claims/manifest.js';
import {withScope} from '../src/db/scope.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('manual carrier scope has exact cents, private revision history and idempotent corrections',async()=>{
  const f=await manualClaimFixture();
  try {
    const path='/carrier-estimate';
    const fresh=await f.get(path,'reader');
    assert.equal(fresh.statusCode,200,fresh.body);
    const empty=fresh.json();
    assert.equal(empty.revision,0);assert.equal(empty.latest,null);
    const baseline=await claimsManifest(f.db.pool,f.writer);
    const base={expectedRevision:0,expectedSha256:null,claimSha256:empty.claimSha256,
      sourceReference:'Carrier estimate 1',estimateDate:f.day,lines:[
        {code:'roof',description:'Replace field roofing',amountCents:'12345'},
        {code:'edge',description:'Replace drip edge',amountCents:'511'}
      ]};
    assert.equal((await f.post(path,base,randomUUID(),'reader')).statusCode,403);
    const hidden=await f.get(path,'offsite');assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const key=randomUUID(),created=await f.post(path,base,key);
    assert.equal(created.statusCode,201,created.body);
    const first=created.json().event;
    assert.equal(first.subtotalCents,'12856');
    assert.deepEqual(first.lines.map((line:{code:string})=>line.code).sort(),['EDGE','ROOF']);
    assert.equal(first.claimSha256,empty.claimSha256);
    const replay=await f.post(path,base,key);
    assert.equal(replay.statusCode,200,replay.body);
    assert.deepEqual(replay.json(),{event:first,replayed:true});
    assert.equal((await f.post(path,{...base,sourceReference:'Other estimate'},key)).statusCode,409);
    assert.equal((await f.post(path,base)).statusCode,409);
    const update={...base,expectedRevision:1,expectedSha256:first.sha256,sourceReference:'Carrier correction 2',
      lines:[{...base.lines[0]!,code:'ROOF',amountCents:'10000'}]};
    for(const amount of ['-1','1.25','001','1000000000000000']){
      assert.equal((await f.post(path,{...update,lines:[{...update.lines[0],amountCents:amount}]})).statusCode,400);
    }
    const duplicate=await f.post(path,{...update,lines:[...update.lines,{...update.lines[0],code:'roof'}]});
    assert.equal(duplicate.statusCode,400);
    assert.equal((await f.post(path,{...update,estimateDate:'1999-01-01'})).statusCode,400);
    const result=await f.post(path,update);assert.equal(result.statusCode,201,result.body);
    const second=result.json().event;
    assert.equal(second.previousSha256,first.sha256);assert.equal(second.subtotalCents,'10000');
    const history=await f.get(path+'/history','reader');assert.equal(history.statusCode,200,history.body);
    assert.deepEqual(history.json().items,[second,first]);
    assert.deepEqual((await f.get(path+'/history?beforeRevision=2')).json().items,[first]);
    const latest=(await f.get(path)).json();
    assert.equal(latest.financialEffect,'none');assert.equal(latest.jobId,f.job.id);
    assert.equal(latest.latest.sha256,second.sha256);
    const retained=await claimsManifest(f.db.pool,f.writer);
    assert.notEqual(retained.sha256,baseline.sha256);
    const permissions=await withScope(f.db.pool,f.writer,async c=>(await c.query(
      "SELECT has_table_privilege(current_user,'roof_ops.claim_carrier_estimate','UPDATE') AS edits, has_table_privilege(current_user,'roof_ops.claim_carrier_estimate','DELETE') AS deletes"
    )).rows[0]);
    assert.deepEqual(permissions,{edits:false,deletes:false});
    await claimCommand(f.db.pool,f.writer,'update',{data:{...f.claimData,notes:'New source revision'}},randomUUID(),f.claim.id,f.claim.revision);
    const stale=await f.post(path,{...update,expectedRevision:2,expectedSha256:second.sha256});
    assert.equal(stale.statusCode,409,stale.body);
  } finally {await f.close();}
});
