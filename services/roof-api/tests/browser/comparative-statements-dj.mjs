import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.cashDifferenceCents,'0');assert.equal(result.equityDifferenceCents,'0');
    assert.ok(event.data.cash.sha256!==event.data.equity.sha256);
    assert.equal(detail.history.find(e=>e.sha256===event.data.cash.sha256).result.calculatedClosingCents,'131000');
    assert.equal(detail.history.find(e=>e.sha256===event.data.equity.sha256).result.calculatedEquityCents,'132000');
    return 'cross-checked the cash and equity rollforwards against both source statements, reopening the $1,310 cash and $1,320 equity editions.';
  });
}
