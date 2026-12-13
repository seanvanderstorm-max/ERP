import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    assert.equal(result.analysisLabel,event.data.label);
    const basis=detail.history.find(e=>e.sha256===event.data.statement.sha256);
    assert.equal(basis.action,'reconcile_management_views');assert.ok(basis.revision<event.revision);
    return 'opened an analysis against an exact reconciled branch, department and center statement edition.';
  });
}
