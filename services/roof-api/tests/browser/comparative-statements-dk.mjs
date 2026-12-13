import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.ok(event.data.commentary.length>8);assert.equal(event.data.checks.sha256,detail.history.findLast(e=>e.action==='check_statement_ties').sha256);
    assert.ok(JSON.stringify(event).includes(event.data.commentary));
    return 'retained the controller commentary together with the exact statement cross-check that supported it.';
  });
}
