import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('line depreciation preserves separate recoverable and nonrecoverable source amounts even when line prices match',async()=>{
  const f=await manualClaimFixture();
  try {
    const basis={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Roof repair scope'};
    const shingle={code:'SHINGLE',description:'Replace field shingles',amountCents:'70885'};
    const labor={code:'LAB',description:'Installation',amountCents:'20000'};
    const carrier=[{...shingle,sourceLocator:'Page 6 item 14',recoverableDepreciationCents:'4002',nonrecoverableDepreciationCents:'0'},
      {...labor,nonrecoverableDepreciationCents:'19000'}];
    const contractor=[{...shingle,sourceLocator:'Worksheet 2',nonrecoverableDepreciationCents:'4002'},
      {...labor,recoverableDepreciationCents:'0'}];
    for(const [path,lines] of [['/carrier-estimate',carrier],['/contractor-scope',contractor]] as const){
      for(const value of ['-5','1000000000000000','08','0.01',null]){
        for(const name of ['recoverableDepreciationCents','nonrecoverableDepreciationCents']){
          const rejected=await f.post(path,{...basis,lines:[{...shingle,[name]:value}]});
          assert.equal(rejected.statusCode,400,rejected.body);
        }
      }
      const original=await f.post(path,{...basis,lines:[shingle,labor]});
      assert.equal(original.statusCode,201,original.body);
      const first=original.json().event;
      const key=randomUUID(),change={...basis,expectedRevision:1,expectedSha256:first.sha256,lines};
      const saved=await f.post(path,change,key);assert.equal(saved.statusCode,201,saved.body);
      const revised=saved.json().event;
      assert.equal(revised.subtotalCents,'90885');assert.deepEqual(revised.lines,lines);
      const duplicate=await f.post(path,change,key);assert.equal(duplicate.statusCode,200,duplicate.body);
      assert.deepEqual(duplicate.json().event,revised);assert.deepEqual((await f.get(path+'/history','reader')).json().items,[revised,first]);
    }
    const comparison=(await f.get('/scope-comparison','reader')).json();
    assert.deepEqual(comparison.lines[1].carrier,carrier[0]);assert.deepEqual(comparison.lines[1].contractor,contractor[0]);
    assert.equal(comparison.differenceCents,'0');assert.equal(comparison.financialEffect,'none');
    assert.equal((await f.get('/carrier-statement')).json().latest,null);
  } finally {await f.close();}
});
