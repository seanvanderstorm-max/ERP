import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {validStoredRate,formatSourceRate,rateDifferenceLabel} from '../src/lib/claim-unit-rate.mjs';

const rate=(unitRateUsd,rateUnit='SQ')=>({unitRateUsd,rateUnit});
test('source rates can be stated without measured quantity, preserving original amounts and legacy lines',()=>{
  const line={code:'ROOF',description:'Roofing',amount:'100.00'};
  for(const [input,expected] of [['0.0000','0'],['250.1200','250.12'],['99999999999.0001','99999999999.0001']]){
    const saved=carrierEstimateLines([{...line,...rate(input)}]);
    assert.equal(saved.subtotalCents,'10000');
    assert.deepEqual(saved.lines[0],{code:'ROOF',description:'Roofing',amountCents:'10000',...rate(expected)});
    assert.ok(validStoredRate(saved.lines[0]));
  }
  assert.deepEqual(carrierEstimateLines([line]).lines[0],{code:'ROOF',description:'Roofing',amountCents:'10000'});
  for(const invalid of [{unitRateUsd:'12'},{rateUnit:'SQ'},rate('-1'),rate('0.12345'),rate('5','DZ'),rate('1e2'),rate('100000000000')]){
    assert.throws(()=>carrierEstimateLines([{...line,...invalid}]));
    assert.equal(validStoredRate(invalid),false);
  }
});

test('same-unit price differences use exact four-place arithmetic and preserve unknown rates',()=>{
  assert.equal(formatSourceRate(rate('0')),'$0.00/SQ');
  assert.equal(formatSourceRate({}),'');
  for(const [carrier,contractor,display] of [[rate('1.05'),rate('1.0625'),'+$0.0125/SQ'],
    [rate('99999999999.9999'),rate('99999999999.9998'),'−$0.0001/SQ'],[rate('0'),rate('0'),'$0.00/SQ'],
    [rate('0'),{},'Rate not stated'],[null,rate('12'),'Rate not stated'],[rate('1'),rate('1','SF'),'Different rate units']])
    assert.equal(rateDifferenceLabel({carrier,contractor}),display);
});
