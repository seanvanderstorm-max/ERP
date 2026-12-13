import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {financialDraft,hasTaxFacts,sourceDifference,validStoredFinancialFacts} from '../src/lib/claim-line-financial-facts.mjs';

test('line tax facts distinguish unknown from explicit zero and preserve exact taxable amounts',()=>{
  const row={code:'ROOF',description:'Roof repair',amount:'99.00'};
  const legacy=carrierEstimateLines([row]).lines[0];
  assert.equal(hasTaxFacts(legacy),false);
  const gross=carrierEstimateLines([{...row,taxAmount:'0.00',taxableAmount:'9999999999999.99',taxBasis:' Materials only '}]);
  assert.equal(gross.subtotalCents,'9900');
  const line=gross.lines[0];
  assert.equal(line.taxCents,'0');
  assert.ok(hasTaxFacts(line)&&validStoredFinancialFacts(line));
  const {taxAmount,taxableAmount,taxBasis}=financialDraft(line);
  assert.deepEqual({taxAmount,taxableAmount,taxBasis},{taxAmount:'0.00',taxableAmount:'9999999999999.99',taxBasis:'Materials only'});
  assert.equal(Object.hasOwn(carrierEstimateLines([{...row,taxBasis:'see page six'}]).lines[0],'taxCents'),false);
  for(const invalid of [{taxAmount:'-1'},{taxableAmount:'3.150'},{taxAmount:'10000000000000'},{taxBasis:'line\nline'}])
    assert.throws(()=>carrierEstimateLines([{...row,...invalid}]));
  assert.equal(validStoredFinancialFacts({taxCents:null}),false);
  assert.equal(validStoredFinancialFacts({taxBasisCents:'00'}),false);
  assert.deepEqual([sourceDifference('0','100'),sourceDifference('100','0'),sourceDifference('0','0')],['+$1.00','−$1.00','$0.00']);
});
