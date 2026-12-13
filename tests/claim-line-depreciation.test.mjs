import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {financialDraft,hasDepreciation,validStoredFinancialFacts} from '../src/lib/claim-line-financial-facts.mjs';

test('recoverable and nonrecoverable depreciation preserve separate source values, including zero',()=>{
  const row={code:'ROOF',description:'Roof repair',amount:'99'};
  const first=carrierEstimateLines([{...row,recoverableAmount:'0'}]);
  assert.equal(first.subtotalCents,'9900');
  const line=first.lines[0];
  assert.ok(hasDepreciation(line)&&validStoredFinancialFacts(line));
  assert.equal(line.recoverableDepreciationCents,'0');assert.equal(Object.hasOwn(line,'nonrecoverableDepreciationCents'),false);
  assert.equal(financialDraft(line).recoverableAmount,'0.00');assert.equal(financialDraft(line).nonrecoverableAmount,'');
  const adjusted=carrierEstimateLines([{...row,nonrecoverableAmount:'9999999999999.99'}]).lines[0];
  assert.equal(adjusted.nonrecoverableDepreciationCents,'999999999999999');
  assert.ok(!hasDepreciation(row));assert.equal(validStoredFinancialFacts({nonrecoverableDepreciationCents:'-1'}),false);
  assert.throws(()=>carrierEstimateLines([{...row,nonrecoverableAmount:'1.200'}]));
});
