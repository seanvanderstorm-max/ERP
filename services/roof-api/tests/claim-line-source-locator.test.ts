import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('a locator stays with the exact claim, worksheet side, line and revision that cited it',async()=>{
  const f=await manualClaimFixture();
  try {
    const input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Scope file'};
    const roof={code:'ROOF',description:'Roof replacement',amountCents:'400'},edge={code:'EDGE',description:'Replace flashing',amountCents:'80'};
    for(const path of ['/carrier-estimate','/contractor-scope']){
      const citation=path==='/carrier-estimate'?'Page 2 · slope B, line 3':'Roof worksheet B, row 14';
      const initial={...input,lines:[{...roof,sourceLocator:'  '+citation+'  '},edge]},key=randomUUID();
      const saved=await f.post(path,initial,key);assert.equal(saved.statusCode,201,saved.body);
      const first=saved.json().event;
      assert.deepEqual(first.lines,[{...roof,sourceLocator:citation},edge]);
      const replay=await f.post(path,{...initial,lines:first.lines},key);assert.equal(replay.statusCode,200,replay.body);
      assert.deepEqual(replay.json(),{event:first,replayed:true});
      assert.equal((await f.post(path,{...initial,lines:[roof,{...edge,sourceLocator:citation}]},key)).statusCode,409);
      const update={...input,expectedRevision:1,expectedSha256:first.sha256};
      for(const invalid of ['','   ','a'.repeat(201),'p. 1\rline 2','p. 2\u0085A',null,{page:2}]){
        const rejected=await f.post(path,{...update,lines:[{...roof,sourceLocator:invalid},edge]});assert.equal(rejected.statusCode,400,rejected.body);
      }
      const next=await f.post(path,{...update,lines:[{...roof,sourceLocator:citation+' corrected'},edge]});
      assert.equal(next.statusCode,201,next.body);
      assert.equal(next.json().event.subtotalCents,'480');
      const history=await f.get(path+'/history','reader');
      assert.equal(history.statusCode,200,history.body);assert.deepEqual(history.json().items,[next.json().event,first]);
    }
    const report=await f.get('/scope-comparison','reader');assert.equal(report.statusCode,200,report.body);
    const [edgeRow,roofRow]=report.json().lines;
    assert.deepEqual([edgeRow.carrier,edgeRow.contractor],[edge,edge]);
    assert.deepEqual([roofRow.carrier.sourceLocator,roofRow.contractor.sourceLocator,roofRow.differenceCents],
      ['Page 2 · slope B, line 3 corrected','Roof worksheet B, row 14 corrected','0']);
  } finally {await f.close();}
});
