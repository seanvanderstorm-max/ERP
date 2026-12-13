import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.disclosedCents,'5000');assert.equal(result.pairs.length,1);
    const [pair]=result.pairs;assert.equal(pair.fromCode,'2400');assert.equal(pair.toCode,'1500');
    assert.equal(pair.amountCents,'5000');
    return 'disclosed a single $50 debt-financed equipment acquisition and traced its two accounts to the reviewed basis.';
  });
}
