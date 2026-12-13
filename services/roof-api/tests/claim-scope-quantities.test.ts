import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {claimsManifest} from '../src/claims/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('observed quantities belong to a single carrier or contractor source revision and preserve amount-only history and replay',async()=>{
  const f=await manualClaimFixture();
  try {
    const claimSha256=(await f.get('/carrier-estimate')).json().claimSha256;
    const original={code:'SHINGLE',description:'Laminated shingles',amountCents:'2400'};
    const ridge={code:'RIDGE',description:'Ridge cap',amountCents:'300'};
    const sources=[
      {path:'/carrier-estimate',table:'roof_ops.claim_carrier_estimate',kind:{},quantity:'15.500',canonical:'15.5',unit:'SQ'},
      {path:'/contractor-scope',table:'roof_ops.claim_contractor_scope',kind:{sourceKind:'contractor_scope'},quantity:'0.001',canonical:'0.001',unit:'SF'}
    ];
    for(const source of sources){
      const {path,table,kind,quantity,canonical,unit}=source;
      const legacy={claimSha256,expectedRevision:0,expectedSha256:null,estimateDate:f.day,sourceReference:'Original worksheet',lines:[original,ridge]};
      const legacyKey=randomUUID();
      const created=await f.post(path,legacy,legacyKey);
      assert.equal(created.statusCode,201,created.body);
      const first=created.json().event;
      assert.deepEqual(first.lines,legacy.lines);
      const hash=await withScope(f.db.pool,f.writer,async c=>(await c.query('SELECT request_sha256 FROM '+table+' WHERE id=$1',[first.id])).rows[0].request_sha256);
      assert.equal(hash,proposalHash({...kind,claimId:f.claim.id,...legacy}));
      const update={...legacy,expectedRevision:1,expectedSha256:first.sha256,sourceReference:'Measured worksheet'};
      for(const invalid of [
        {quantity:'1'},{unit:'SQ'},{quantity:'1',unit:'yards'},{quantity:null,unit:null},{quantity:1,unit:'SQ'},
        ...['0','0.000','00.1','-1','1e2','1.0021','1000000000','1\nX'].map(quantity=>({quantity,unit:'SQ'}))
      ]){
        const rejected=await f.post(path,{...update,lines:[{...original,...invalid}]});
        assert.equal(rejected.statusCode,400,rejected.body);
      }
      const newKey=randomUUID(),lines=[{...original,quantity,unit},ridge];
      const updated=await f.post(path,{...update,lines},newKey);
      assert.equal(updated.statusCode,201,updated.body);
      const measured=updated.json().event;
      const canonicalLines=[{...original,quantity:canonical,unit},ridge];
      assert.deepEqual(measured.lines,canonicalLines);
      assert.equal(measured.subtotalCents,'2700');
      assert.equal(measured.previousSha256,first.sha256);
      const replay=await f.post(path,{...update,lines:canonicalLines},newKey);
      assert.equal(replay.statusCode,200,replay.body);
      assert.deepEqual(replay.json(),{event:measured,replayed:true});
      const conflict=await f.post(path,{...update,lines:[{...original,quantity:'1',unit},ridge]},newKey);
      assert.equal(conflict.statusCode,409,conflict.body);
      const replayLegacy=await f.post(path,legacy,legacyKey);
      assert.equal(replayLegacy.statusCode,200,replayLegacy.body);
      assert.deepEqual(replayLegacy.json(),{event:first,replayed:true});
      const history=await f.get(path+'/history','reader');
      assert.equal(history.statusCode,200,history.body);
      assert.deepEqual(history.json().items,[measured,first]);
    }
    const report=await f.get('/scope-comparison','reader');
    assert.equal(report.statusCode,200,report.body);
    const comparison=report.json(),row=comparison.lines.find((line:{code:string})=>line.code==='SHINGLE');
    assert.deepEqual([row.carrier.quantity,row.carrier.unit,row.contractor.quantity,row.contractor.unit],['15.5','SQ','0.001','SF']);
    assert.deepEqual([comparison.carrierSubtotalCents,comparison.contractorSubtotalCents,comparison.differenceCents],['2700','2700','0']);
    assert.equal((await claimsManifest(f.db.pool,f.writer)).sha256.length,64);
  } finally {await f.close();}
});
