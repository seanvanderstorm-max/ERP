import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    assert.equal(event.data.code,'1000');assert.equal(event.data.designation,'cash');
    assert.equal(result.priorCents,'100000');assert.equal(result.currentCents,'131000');
    return 'designated operating cash and verified the source balances of $1,000 in January and $1,310 in February.';
  });
}
