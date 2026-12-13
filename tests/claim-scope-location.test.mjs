import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {sameRowLocation,scopeLineKey,scopeLineLabel,validLinkedLocation,validRowLocation} from '../src/lib/claim-roof-location.mjs';

test('source codes can repeat at distinct roofs, and worksheet identities conserve the original spelling',()=>{
  const row={code:'rf',description:'Re-roof',amount:'10'};
  const east={...row,roofLocation:'  East slope '},west={...row,roofLocation:'West slope'};
  const source=carrierEstimateLines([east,west]);
  assert.equal(source.subtotalCents,'2000');assert.deepEqual(source.lines.map(scopeLineLabel),['RF · East slope','RF · West slope']);
  for(const lines of [[east,{...row,roofLocation:'ｅＡＳＴ   slope'}],[row,east],[west,row],[row,row]])
    assert.throws(()=>carrierEstimateLines(lines),/repeats code/);
  const code=scopeLineKey('RF','East slope');
  assert.equal(code,'RF@6561737420736c6f7065');
  const summary={code,sourceCode:'RF',roofLocation:'East slope'};
  assert.ok(validRowLocation(summary)&&sameRowLocation(summary,{code:'RF',roofLocation:'EAST  slope'}));
  assert.equal(sameRowLocation(summary,{code:'RF',roofLocation:'West slope'}),false);
  assert.equal(validRowLocation({...summary,roofLocation:'west slope'}),false);
  assert.equal(scopeLineLabel({code}),'RF · east slope');assert.ok(validLinkedLocation({code}));
  assert.equal(validLinkedLocation({code:'RF@ff'}),false);
  assert.equal(scopeLineLabel({code:'RF'}),'RF');
  assert.throws(()=>carrierEstimateLines([{...row,roofLocation:'East\nWest'}]),/single-line/);
});
