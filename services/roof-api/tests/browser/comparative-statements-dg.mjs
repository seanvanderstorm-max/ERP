import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.openingAccountCents,'60000');assert.equal(result.priorEarningsCents,'30000');
    assert.equal(result.openingEquityCents,'90000');assert.equal(result.reportedEquityCents,'132000');
    return 'verified $900 opening equity from $600 of recorded capital and $300 of prior earnings against February’s $1,320 close.';
  });
}
