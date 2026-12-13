import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const ar=result.rows.find(x=>x.code==='1110'),cash=result.rows.find(x=>x.code==='1000');
    assert.equal(ar.changeCents,'6000');assert.equal(ar.changeBasisPoints,'3000');
    assert.equal(cash.changeCents,'31000');assert.equal(cash.changeBasisPoints,'3100');
    return 'calculated a 30% increase on the renamed receivables account and 31% on cash, with each percentage traced to the prior balance.';
  });
}
