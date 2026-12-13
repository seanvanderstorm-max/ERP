import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines,validStoredSourceLocator} from '../src/lib/carrier-estimate-form.mjs';

test('a source locator identifies one immutable estimate line without changing its amount',()=>{
  const row={code:'Roof',description:'Decking',amount:'125.00'};
  const saved=carrierEstimateLines([{...row,sourceLocator:'  Worksheet A · p. 7 / Roof east  '},{...row,code:'Trim'}]);
  assert.equal(saved.subtotalCents,'25000');
  assert.equal(saved.lines[0].sourceLocator,'Worksheet A · p. 7 / Roof east');
  assert.ok(saved.lines.every(validStoredSourceLocator));
  assert.equal(Object.hasOwn(saved.lines[1],'sourceLocator'),false);
  for(const invalid of ['page\nline','x'.repeat(201),3]){
    assert.throws(()=>carrierEstimateLines([{...row,sourceLocator:invalid}]),/source locator/i);
    assert.equal(validStoredSourceLocator({sourceLocator:invalid}),false);
  }
  assert.equal(validStoredSourceLocator({sourceLocator:' page 7'}),false);
  assert.equal(validStoredSourceLocator({sourceLocator:'x'.repeat(200)}),true);
  assert.equal(Object.hasOwn(carrierEstimateLines([{...row,sourceLocator:'  '}]).lines[0],'sourceLocator'),false);
});
