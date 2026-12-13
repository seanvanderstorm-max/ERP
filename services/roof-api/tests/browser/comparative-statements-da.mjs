import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.openingCashCents,'100000');assert.equal(result.reportedClosingCents,'131000');
    assert.deepEqual(result.rows.map(row=>row.code),['1000']);
    assert.equal(result.sources.prior.sha256,detail.workbook.priorClose.seal.sha256);
    return 'traced $1,000 opening cash and $1,310 reported closing cash to the designated account in the frozen comparison.';
  });
}
