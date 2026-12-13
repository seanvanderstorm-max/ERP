import assert from 'node:assert/strict';
import {test} from 'node:test';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

const carrierPath='/carrier-estimate',contractorPath='/contractor-scope';
const item=(code:string,amountCents:string,quantity?:string,unit?:string)=>({
  code,description:code+' source measurement',amountCents,...(quantity?{quantity,unit}:{})
});

test('mixed area units remain in their original source lines when a later carrier revision uses comparable units',async()=>{
  const f=await manualClaimFixture();
  try {
    const claimSha256=(await f.get(carrierPath)).json().claimSha256;
    const base={claimSha256,expectedRevision:0,expectedSha256:null,estimateDate:f.day,sourceReference:'Field worksheet'};
    const carrierLines=[item('DECK','10305','1.125','SQ'),item('PATCH','405','72.005','SF')];
    const contractorLines=[item('DECK','10407','112.501','SF'),item('PATCH','405','0.72','SQ')];
    const saved=await f.post(carrierPath,{...base,lines:carrierLines});
    assert.equal(saved.statusCode,201,saved.body);
    const original=saved.json().event;
    const source=await f.post(contractorPath,{...base,lines:contractorLines});
    assert.equal(source.statusCode,201,source.body);
    const comparison=await f.get('/scope-comparison','reader');assert.equal(comparison.statusCode,200,comparison.body);
    const first=comparison.json();
    assert.deepEqual(first.lines.map((row:{carrier:object;contractor:object;quantityVariance:unknown})=>[row.carrier,row.contractor,row.quantityVariance]),[
      [carrierLines[0],contractorLines[0],null],[carrierLines[1],contractorLines[1],null]
    ]);
    assert.deepEqual([first.carrierSubtotalCents,first.contractorSubtotalCents,first.differenceCents],['10710','10812','102']);
    const corrected=await f.post(carrierPath,{...base,expectedRevision:original.revision,expectedSha256:original.sha256,
      sourceReference:'Carrier remeasurement in square feet',lines:[item('DECK','10305','112.5','SF'),carrierLines[1]]});
    assert.equal(corrected.statusCode,201,corrected.body);
    const next=(await f.get('/scope-comparison','reader')).json();
    assert.equal(next.carrier.sha256,corrected.json().event.sha256);
    assert.equal(next.contractor.sha256,source.json().event.sha256);
    assert.deepEqual(next.lines.map((row:{quantityVariance:unknown})=>row.quantityVariance),[{quantity:'0.001',unit:'SF'},null]);
    assert.equal(next.differenceCents,first.differenceCents);
    assert.deepEqual((await f.get(carrierPath+'/history?beforeRevision=2','reader')).json().items,[original]);
  } finally {await f.close();}
});

test('revised linear and unmeasured contractor scope clears a previously comparable quantity while preserving dollars',async()=>{
  const f=await manualClaimFixture();
  try {
    const claimSha256=(await f.get(carrierPath)).json().claimSha256;
    const base={claimSha256,expectedRevision:0,expectedSha256:null,estimateDate:f.day,sourceReference:'Repair quantities'};
    const originalLines=[item('FLASH','4000','19','SF'),item('TAPE','255','5','LF')];
    const carrier=await f.post(carrierPath,{...base,lines:[item('FLASH','4000','20','SF'),item('TAPE','250','4','LF')]});
    assert.equal(carrier.statusCode,201,carrier.body);
    const saved=await f.post(contractorPath,{...base,lines:originalLines});
    assert.equal(saved.statusCode,201,saved.body);
    const original=saved.json().event;
    const first=(await f.get('/scope-comparison','reader')).json();
    assert.deepEqual(first.lines.map((row:{quantityVariance:unknown})=>row.quantityVariance),[{quantity:'-1',unit:'SF'},{quantity:'1',unit:'LF'}]);
    const revision={...base,expectedRevision:1,expectedSha256:original.sha256,sourceReference:'Linear flashing; tape pending',
      lines:[item('FLASH','4000','19','LF'),item('TAPE','255')]};
    const savedRevision=await f.post(contractorPath,revision);
    assert.equal(savedRevision.statusCode,201,savedRevision.body);
    assert.equal((await f.post(contractorPath,{...revision,lines:originalLines})).statusCode,409);
    const next=(await f.get('/scope-comparison','reader')).json();
    assert.equal(next.carrier.sha256,carrier.json().event.sha256);
    assert.equal(next.contractor.sha256,savedRevision.json().event.sha256);
    assert.deepEqual(next.lines.map((row:{contractor:object;quantityVariance:unknown})=>[row.contractor,row.quantityVariance]),[
      [revision.lines[0],null],[revision.lines[1],null]
    ]);
    assert.deepEqual([next.carrierSubtotalCents,next.contractorSubtotalCents,next.differenceCents],['4250','4255','5']);
    assert.deepEqual((await f.get(contractorPath+'/history?beforeRevision=2','reader')).json().items,[original]);
  } finally {await f.close();}
});
