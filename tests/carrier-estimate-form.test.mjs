import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines,validStoredMeasurement} from '../src/lib/carrier-estimate-form.mjs';

test('manual carrier lines normalize codes and total the entered cents exactly',()=>{
  const result=carrierEstimateLines([
    {code:' removal ',description:' Tear-off ',amount:'1000000000000.09'},
    {code:'METAL-2',description:'Edge metal',amount:'0.02'}
  ]);
  assert.equal(result.lines[0].code,'REMOVAL');assert.equal(result.lines[0].description,'Tear-off');
  assert.equal(result.lines[0].amountCents,'100000000000009');assert.equal(result.subtotalCents,'100000000000011');
});
test('a repeated code or sub-cent entry cannot be saved',()=>{
  const valid={code:'ROOF',description:'Roofing',amount:'10.00'};
  assert.throws(()=>carrierEstimateLines([valid,{...valid,code:' roof '}]),/repeats code/);
  assert.throws(()=>carrierEstimateLines([{...valid,code:'.ROOF'}]),/starting with a letter or number/);
  assert.throws(()=>carrierEstimateLines([{...valid,amount:'10.001'}]),/two decimal places/);
  assert.throws(()=>carrierEstimateLines([{...valid,amount:'-0.01'}]),/dollar amount/);
});

test('measured and amount-only lines preserve source amounts and exact quantities',()=>{
  const row={code:'A',description:'Membrane',amount:'17.04'};
  const result=carrierEstimateLines([row,{...row,code:'B',quantity:'12.500',unit:'SQ'}]);
  assert.deepEqual(result.lines[0],{code:'A',description:'Membrane',amountCents:'1704'});
  assert.deepEqual(result.lines[1],{code:'B',description:'Membrane',amountCents:'1704',quantity:'12.5',unit:'SQ'});
  assert.equal(result.subtotalCents,'3408');
  for(const [quantity,unit] of [['','SQ'],['12',''],['0.000','SQ'],['2.0001','SF'],['1e3','LF'],['1','unknown']])
    assert.throws(()=>carrierEstimateLines([{...row,quantity,unit}]),/Line 1 needs/);
  assert.ok(result.lines.every(validStoredMeasurement));
  assert.equal(validStoredMeasurement({quantity:'0.010',unit:'LF'}),false);
  assert.equal(validStoredMeasurement({unit:'LF'}),false);
});
