import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {validStoredWasteBasis} from '../src/lib/claim-waste-basis.mjs';

test('the quoted quantity, measured area, purchase packs and source waste wording remain independent',()=>{
  const row={code:'SH',description:'Shingles',amount:'100',quantity:'22',unit:'SQ',measuredQuantity:'20.010',
    measuredUnit:'SQ',purchaseQuantity:'68',purchaseUnit:'BDL',wasteBasis:'  Hips per worksheet, included  '};
  const {lines,subtotalCents}=carrierEstimateLines([row]);
  assert.equal(subtotalCents,'10000');
  assert.deepEqual(lines[0],{code:'SH',description:'Shingles',amountCents:'10000',quantity:'22',unit:'SQ',
    measuredQuantity:'20.01',measuredUnit:'SQ',purchaseQuantity:'68',purchaseUnit:'BDL',wasteBasis:'Hips per worksheet, included'});
  assert.ok(validStoredWasteBasis(lines[0]));
  for(const invalid of [{purchaseUnit:''},{measuredQuantity:''},{purchaseQuantity:'0.000'},{wasteBasis:'a\nb'},{wasteBasis:'x'.repeat(201)}])
    assert.throws(()=>carrierEstimateLines([{...row,...invalid}]));
  assert.equal(validStoredWasteBasis({...lines[0],measuredQuantity:'20.010'}),false);
  const legacy={code:'A',description:'Legacy',amount:'1'};
  assert.deepEqual(carrierEstimateLines([legacy]).lines[0],{code:'A',description:'Legacy',amountCents:'100'});
  assert.equal(carrierEstimateLines([{...legacy,wasteBasis:'No allowance stated'}]).lines[0].purchaseQuantity,undefined);
});
