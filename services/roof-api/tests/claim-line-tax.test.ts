import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('stated tax, taxable base and explanatory wording are independent source facts across estimate revisions',async()=>{
  const f=await manualClaimFixture();
  try {
    const input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Printed tax detail'};
    const material={code:'MAT',description:'Shingles',amountCents:'88900'};
    const labor={code:'LAB',description:'Installation',amountCents:'56000'};
    const order={code:'DEL',description:'Delivery',amountCents:'12500'};
    const bySide=[
      {path:'/carrier-estimate',lines:[{...material,taxCents:'737',taxBasisCents:'8933',taxBasis:'Materials only'},labor,{...order,taxBasis:'See delivery schedule'}]},
      {path:'/contractor-scope',lines:[{...material,taxCents:'0'}, {...labor,taxBasisCents:'0'}, order]}
    ];
    for(const {path,lines} of bySide){
      for(const invalid of [{taxCents:1},{taxCents:'-1'},{taxBasisCents:'00'},{taxBasisCents:'1000000000000000'},{taxCents:null},
        {taxBasis:'x'.repeat(201)},{taxBasis:'bad\nwords'}]){
        assert.equal((await f.post(path,{...input,lines:[{...material,...invalid}]})).statusCode,400);
      }
      const key=randomUUID(),body={...input,lines};
      const saved=await f.post(path,body,key);assert.equal(saved.statusCode,201,saved.body);
      const first=saved.json().event;assert.deepEqual(first.lines,lines);assert.equal(first.subtotalCents,'157400');
      const replay=await f.post(path,body,key);assert.equal(replay.statusCode,200,replay.body);
      assert.deepEqual(replay.json().event,first);
      const revised=await f.post(path,{...input,expectedRevision:1,expectedSha256:first.sha256,lines:[...lines,{code:'FEE',description:'Additional line',amountCents:'0',taxBasis:'  Stated base only  '}]});
      assert.equal(revised.statusCode,201,revised.body);assert.equal(revised.json().event.lines[3].taxBasis,'Stated base only');
      assert.deepEqual((await f.get(path+'/history?beforeRevision=2','reader')).json().items,[first]);
    }
    const comparison=(await f.get('/scope-comparison','reader')).json();
    const row=comparison.lines.find((r:{code:string})=>r.code==='MAT');
    assert.deepEqual([row.carrier.taxCents,row.carrier.taxBasisCents,row.contractor.taxCents,Object.hasOwn(row.contractor,'taxBasisCents')],['737','8933','0',false]);
    assert.deepEqual([comparison.differenceCents,comparison.carrierSubtotalCents,comparison.contractorSubtotalCents],['0','157400','157400']);
  } finally {await f.close();}
});
