import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    assert.equal(result.transferCents,'1000');
    const original=detail.history.find(e=>e.sha256===event.data.original.sha256);
    assert.ok(original);assert.ok(event.data.reference.trim());
    return 'referenced the original approved $10 transfer and retained the documented request to reverse it for independent review.';
  });
}
