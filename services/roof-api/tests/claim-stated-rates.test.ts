import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('source-stated rates retain their own units, exact precision and zero independently of quantities and totals',async()=>{
  const f=await manualClaimFixture();
  try {
    const base={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      estimateDate:f.day,sourceReference:'Quoted repair scope'};
    const measured={code:'DECK',description:'Repair measured decking',quantity:'1.25',unit:'SQ',amountCents:'913'};
    const fee={code:'ACCESS',description:'Access equipment',amountCents:'527'};
    for(const path of ['/carrier-estimate','/contractor-scope']){
      const previousBody={...base,lines:[measured,fee]},previousKey=randomUUID();
      const initial=await f.post(path,previousBody,previousKey);assert.equal(initial.statusCode,201,initial.body);
      const first=initial.json().event;
      assert.deepEqual(first.lines,previousBody.lines);
      const update={...base,expectedRevision:1,expectedSha256:first.sha256,sourceReference:'Breakdown with supplier rates'};
      const isCarrier=path==='/carrier-estimate';
      const units={unitRateUsd:isCarrier?'12.3040':'99999999999.9999',rateUnit:'SF'};
      const canonical={unitRateUsd:isCarrier?'12.304':'99999999999.9999',rateUnit:'SF'};
      const zero={unitRateUsd:'0.0000',rateUnit:'DAY'};
      const key=randomUUID();
      const result=await f.post(path,{...update,lines:[{...measured,...units},{...fee,...zero}]},key);
      assert.equal(result.statusCode,201,result.body);
      const event=result.json().event;
      const normalized=[{...measured,...canonical},{...fee,unitRateUsd:'0',rateUnit:'DAY'}];
      assert.deepEqual(event.lines,normalized);
      assert.equal(event.subtotalCents,first.subtotalCents);assert.equal(event.subtotalCents,'1440');
      assert.equal(event.previousSha256,first.sha256);
      const replay=await f.post(path,{...update,lines:normalized},key);
      assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(replay.json(),{event,replayed:true});
      const changed=await f.post(path,{...update,lines:[{...measured,...canonical,rateUnit:'SQ'},normalized[1]]},key);
      assert.equal(changed.statusCode,409,changed.body);
      const previous=await f.post(path,previousBody,previousKey);
      assert.equal(previous.statusCode,200,previous.body);assert.deepEqual(previous.json(),{event:first,replayed:true});
      assert.deepEqual((await f.get(path+'/history','reader')).json().items,[event,first]);
    }
    const comparison=(await f.get('/scope-comparison','reader')).json();
    assert.deepEqual(comparison.lines.map((row:{code:string;carrier:{unitRateUsd:string};contractor:{unitRateUsd:string};differenceCents:string})=>[
      row.code,row.carrier.unitRateUsd,row.contractor.unitRateUsd,row.differenceCents]),[
      ['ACCESS','0','0','0'],['DECK','12.304','99999999999.9999','0']
    ]);
    const sheet=await f.post('/variance-worksheet',{action:'prepare',expectedRevision:0,expectedSha256:null,
      carrierSha256:comparison.carrier.sha256,contractorSha256:comparison.contractor.sha256,decisions:[]});
    assert.equal(sheet.statusCode,201,sheet.body);
    assert.deepEqual(sheet.json().event.lines,[]);
  } finally {await f.close();}
});

test('invalid source rate pairs cannot create an estimate or silently fall back to the quantity unit',async()=>{
  const f=await manualClaimFixture();
  try {
    const claimSha256=(await f.get('/carrier-estimate')).json().claimSha256;
    const base={expectedRevision:0,expectedSha256:null,claimSha256,estimateDate:f.day,sourceReference:'Draft repair scope'};
    const line={code:'FLASH',description:'Flashing',quantity:'4',unit:'LF',amountCents:'2481'};
    for(const path of ['/carrier-estimate','/contractor-scope']){
      for(const invalid of [{unitRateUsd:'1'},{rateUnit:'LF'},{unitRateUsd:'10',rateUnit:'yard'},
        ...[null,0,'','0.00001','01.4','-1','1e4','100000000000'].map(unitRateUsd=>({unitRateUsd,rateUnit:'LF'}))]){
        const response=await f.post(path,{...base,lines:[{...line,...invalid}]});
        assert.equal(response.statusCode,400,response.body);
      }
      assert.equal((await f.get(path)).json().revision,0);
    }
  } finally {await f.close();}
});
