import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.calculatedEquityCents,'132000');assert.equal(result.reportedEquityCents,'132000');
    assert.equal(result.differenceCents,'0');
    const movement=detail.history.find(e=>e.sha256===event.data.movement.sha256).result;
    assert.equal(BigInt(movement.openingEquityCents)+BigInt(movement.currentEarningsCents)+BigInt(movement.capitalMovementCents),132000n);
    return 'reconciled opening equity, current earnings and documented capital to $1,320, with no difference from the sealed balance sheet.';
  });
}
