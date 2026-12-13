import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.openingEquityCents,'90000');assert.equal(result.currentEarningsCents,'38000');
    assert.equal(result.capitalMovementCents,'4000');assert.equal(result.noncashEquityCents,'0');
    assert.equal(result.capitalReference,detail.history.find(e=>e.sha256===result.financing.sha256).data.capitalReference);
    return 'traced the $40 owner contribution through its documented financing source and preserved $380 current income as a separate equity movement.';
  });
}
