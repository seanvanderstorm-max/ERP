import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.netFlowCents,'4000');assert.equal(result.capitalMovementCents,'4000');
    assert.equal(result.priorEarningsTransferCents,'30000');assert.equal(result.capitalReference,event.data.capitalReference);
    assert.equal(result.rows.find(row=>row.code==='2400').cashEffectCents,'0');
    return 'separated a documented $40 cash contribution from $300 of prior profit transferred to equity and $50 of equipment debt.';
  });
}
