import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {validStoredInclusion} from '../src/lib/claim-scope-inclusion.mjs';

test('source inclusions and exclusions require their own reason and preserve the stated line amount',()=>{
  const row={code:'GUTTER',description:'Gutter allowance',amount:'10'};
  for(const scopeStatus of ['included','excluded']){
    const r=carrierEstimateLines([{...row,scopeStatus,scopeReason:'  Original line note. '}]);
    assert.equal(r.subtotalCents,'1000');
    assert.deepEqual([r.lines[0].scopeStatus,r.lines[0].scopeReason],[scopeStatus,'Original line note.']);
    assert.ok(validStoredInclusion(r.lines[0]));
  }
  for(const facts of [{scopeStatus:'excluded'},{scopeReason:'Missing status'},{scopeStatus:'pending',scopeReason:'Evidence'},
    {scopeStatus:'included',scopeReason:'one\ntwo'},{scopeStatus:'excluded',scopeReason:'x'.repeat(201)}]){
    assert.throws(()=>carrierEstimateLines([{...row,...facts}]));
    assert.equal(validStoredInclusion(facts),false);
  }
  assert.equal(Object.hasOwn(carrierEstimateLines([row]).lines[0],'scopeStatus'),false);
});
