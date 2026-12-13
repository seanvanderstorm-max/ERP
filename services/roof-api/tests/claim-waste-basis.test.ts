import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('measured, purchased and printed quantities remain distinct observations in retained carrier and roofer revisions',async()=>{
  const f=await manualClaimFixture();
  try {
    const input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      sourceReference:'Product worksheet',estimateDate:f.day};
    const shingle={code:'SHINGLE',description:'Field roofing',quantity:'2',unit:'SQ',unitRateUsd:'75',rateUnit:'BDL',amountCents:'4318'};
    const tape={code:'TAPE',description:'Underlayment seam tape',amountCents:'900'};
    const note={code:'MISC',description:'Ridge allowance',amountCents:'0'};
    for(const path of ['/carrier-estimate','/contractor-scope']){
      const old={...input,lines:[shingle,tape,note]},oldKey=randomUUID();
      const firstResponse=await f.post(path,old,oldKey);assert.equal(firstResponse.statusCode,201,firstResponse.body);
      const original=firstResponse.json().event;
      const carrier=path==='/carrier-estimate',measured=carrier?'182.25':'181.994',purchased=carrier?'7':'6';
      const rawLines=[
        {...shingle,measuredQuantity:measured,measuredUnit:'SF',purchaseQuantity:purchased+'.000',purchaseUnit:'BDL',wasteBasis:'  Includes hip cuts per sheet 2  '},
        carrier?{...tape,measuredQuantity:'13.003',measuredUnit:'LF'}:{...tape,purchaseQuantity:'1',purchaseUnit:'ROLL'},
        {...note,wasteBasis:'Packed as shipped; quantity unspecified'}
      ];
      const canonicalLines=[{...rawLines[0],purchaseQuantity:purchased,wasteBasis:'Includes hip cuts per sheet 2'},rawLines[1],rawLines[2]];
      const revision={...input,expectedRevision:1,expectedSha256:original.sha256,lines:rawLines},key=randomUUID();
      const save=await f.post(path,revision,key);assert.equal(save.statusCode,201,save.body);
      const revised=save.json().event;
      assert.deepEqual(revised.lines,canonicalLines);
      assert.equal(revised.subtotalCents,'5218');assert.equal(revised.subtotalCents,original.subtotalCents);
      const retry=await f.post(path,{...revision,lines:canonicalLines},key);
      assert.equal(retry.statusCode,200,retry.body);assert.deepEqual(retry.json(),{event:revised,replayed:true});
      const altered=await f.post(path,{...revision,lines:[{...canonicalLines[0],purchaseUnit:'BOX'},rawLines[1],rawLines[2]]},key);
      assert.equal(altered.statusCode,409,altered.body);
      assert.deepEqual((await f.get(path+'/history','reader')).json().items,[revised,original]);
      const legacyRetry=await f.post(path,old,oldKey);assert.equal(legacyRetry.statusCode,200,legacyRetry.body);
      assert.deepEqual(legacyRetry.json().event,original);
    }
    const comparison=(await f.get('/scope-comparison','reader')).json();
    assert.equal(comparison.differenceCents,'0');
    const row=comparison.lines.find((line:{code:string})=>line.code==='SHINGLE');
    assert.deepEqual([row.carrier.purchaseQuantity,row.contractor.purchaseQuantity,row.quantityVariance],['7','6',{quantity:'0',unit:'SQ'}]);
    const sheet=await f.post('/variance-worksheet',{action:'prepare',expectedRevision:0,expectedSha256:null,
      carrierSha256:comparison.carrier.sha256,contractorSha256:comparison.contractor.sha256,decisions:[]});
    assert.equal(sheet.statusCode,201,sheet.body);assert.deepEqual(sheet.json().event.lines,[]);
  } finally {await f.close();}
});

test('partial or out-of-range quantity pairs and invalid waste descriptions reject the entire source entry',async()=>{
  const f=await manualClaimFixture();
  try {
    const input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      sourceReference:'Supplier quote',estimateDate:f.day};
    const line={code:'ROOF',description:'Roof section',amountCents:'87'};
    for(const path of ['/carrier-estimate','/contractor-scope']){
      const invalid:object[]=[
        {measuredQuantity:'1',unit:'SF'},{measuredUnit:'SF',purchaseQuantity:'2',purchaseUnit:'SQ'},
        {purchaseQuantity:'1',measuredUnit:'SF',measuredQuantity:'1'},{purchaseUnit:'SQ'},
        {measuredQuantity:'0.000',measuredUnit:'SF'},{purchaseQuantity:'1.0001',purchaseUnit:'BDL'},
        {measuredQuantity:'1000000000',measuredUnit:'SF'},{purchaseQuantity:'1',purchaseUnit:'SQUARE'},
        ...['','  ','x'.repeat(201),'line\nfeed','line\u0085separator',null].map(wasteBasis=>({wasteBasis}))
      ];
      for(const observation of invalid){
        const rejected=await f.post(path,{...input,lines:[{...line,...observation}]});
        assert.equal(rejected.statusCode,400,rejected.body);
      }
      assert.equal((await f.get(path)).json().revision,0);
    }
  } finally {await f.close();}
});
