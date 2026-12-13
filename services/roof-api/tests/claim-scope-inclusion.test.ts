import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('inclusion, express exclusion and an unstated scope remain distinct on each estimate edition',async()=>{
  const f=await manualClaimFixture();
  try {
    const input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Scope worksheet'};
    const deck={code:'DECK',description:'Decking',amountCents:'2000'},edge={code:'EDGE',description:'Edges',amountCents:'0'};
    const carrier='/carrier-estimate',contractor='/contractor-scope';
    for(const [side,scopeStatus] of [[carrier,'excluded'],[contractor,'included']] as const){
      const sourceReason=scopeStatus==='included'?'Allowance includes damaged boards':'Excluded per page 4, clause 6';
      const lines=[{...deck,scopeStatus,scopeReason:'  '+sourceReason+'  '},edge],key=randomUUID();
      for(const invalid of [{scopeStatus},{scopeReason:sourceReason},{scopeStatus:'assumed',scopeReason:sourceReason},
        {scopeStatus,scopeReason:'  '},{scopeStatus,scopeReason:'x'.repeat(201)},{scopeStatus,scopeReason:'bad\nwording'}]){
        const result=await f.post(side,{...input,lines:[{...deck,...invalid}]});
        assert.equal(result.statusCode,400,result.body);
      }
      const created=await f.post(side,{...input,lines},key);assert.equal(created.statusCode,201,created.body);
      const first=created.json().event;
      assert.deepEqual(first.lines,[{...deck,scopeStatus,scopeReason:sourceReason},edge]);
      assert.equal(first.subtotalCents,'2000');
      const duplicate=await f.post(side,{...input,lines:first.lines},key);assert.equal(duplicate.statusCode,200,duplicate.body);
      const conflict=await f.post(side,{...input,lines:[{...deck,scopeStatus,scopeReason:'Different reason'}]},key);
      assert.equal(conflict.statusCode,409,conflict.body);
    }
    const read=await f.get('/scope-comparison','reader');assert.equal(read.statusCode,200,read.body);
    const report=read.json(),[deckRow,edgeRow]=report.lines;
    assert.deepEqual([deckRow.carrier.scopeStatus,deckRow.contractor.scopeStatus,deckRow.differenceCents],['excluded','included','0']);
    assert.deepEqual([edgeRow.carrier,edgeRow.contractor],[edge,edge]);
    const revised=await f.post(carrier,{...input,expectedRevision:1,expectedSha256:report.carrier.sha256,lines:[deck,edge]});
    assert.equal(revised.statusCode,201,revised.body);
    const fresh=(await f.get('/scope-comparison')).json();
    assert.deepEqual(fresh.lines[0].carrier,deck);assert.equal(fresh.lines[0].contractor.scopeStatus,'included');
    assert.equal(fresh.carrierSubtotalCents,'2000');
    const prior=(await f.get(carrier+'/history?beforeRevision=2','reader')).json().items[0];
    assert.equal(prior.lines[0].scopeStatus,'excluded');assert.equal(prior.sha256,report.carrier.sha256);
  } finally {await f.close();}
});
