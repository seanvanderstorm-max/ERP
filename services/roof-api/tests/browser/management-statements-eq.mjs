import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    assert.equal(result.commentary,event.data.commentary);assert.ok(result.commentary.length>12);
    assert.ok(detail.history.some(e=>e.sha256===event.data.reconciliation.sha256&&e.action==='reconcile_management_adjustments'));
    return 'retained management’s explanation against the exact reconciliation and the original company balances.';
  });
}
