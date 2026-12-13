import assert from 'node:assert/strict';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('per-line cash value reconciliation uses exact source values and explains missing evidence by side',async()=>{
  const f=await manualClaimFixture();
  try {
    const input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Stated cash value by roof scope line'};
    const line=(code:string,values:object)=>({code,description:code,amountCents:'3789',...values});
    const base={rcvCents:'100000',recoverableDepreciationCents:'2050',nonrecoverableDepreciationCents:'800'};
    const carrier=[line('FIELD',{...base,statedAcvCents:'97150'}),line('RIDGE',{statedAcvCents:'0'}),line('LABOR',{...base,statedAcvCents:'97160'})];
    const contractor=[line('FIELD',{...base,statedAcvCents:'97149'}),line('RIDGE',{}),line('NOWORK',{rcvCents:'0',statedAcvCents:'0',recoverableDepreciationCents:'0',nonrecoverableDepreciationCents:'0'})];
    for(const [path,lines] of [['/carrier-estimate',carrier],['/contractor-scope',contractor]] as const){
      const bad=await f.post(path,{...input,lines:[line('BAD',{rcvCents:'12.30',statedAcvCents:'1'})]});assert.equal(bad.statusCode,400,bad.body);
      const saved=await f.post(path,{...input,lines});assert.equal(saved.statusCode,201,saved.body);
      const original=saved.json().event;
      assert.deepEqual(original.lines,lines);
      assert.equal(original.subtotalCents,'11367');
      assert.deepEqual((await f.get(path+'/history','reader')).json().items,[original]);
    }
    const first=await f.get('/scope-comparison','reader');assert.equal(first.statusCode,200,first.body);
    const byCode=Object.fromEntries(first.json().lines.map((r:{code:string;cashValueCheck:unknown})=>[r.code,r.cashValueCheck]));
    assert.deepEqual(byCode.FIELD,{carrier:{status:'matches',differenceCents:'0',missing:[]},contractor:{status:'difference',differenceCents:'1',missing:[]}});
    assert.deepEqual(byCode.LABOR,{carrier:{status:'difference',differenceCents:'-10',missing:[]},contractor:null});
    assert.deepEqual(byCode.NOWORK,{carrier:null,contractor:{status:'matches',differenceCents:'0',missing:[]}});
    assert.deepEqual(byCode.RIDGE,{carrier:{status:'unknown',differenceCents:null,missing:['rcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents']},
      contractor:{status:'unknown',differenceCents:null,missing:['rcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','statedAcvCents']}});
    assert.equal(first.json().differenceCents,'0');assert.equal((await f.get('/carrier-statement','reader')).json().latest,null);
  } finally {await f.close();}
});
