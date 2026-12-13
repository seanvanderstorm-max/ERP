import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    const proposal=detail.history.find(e=>e.sha256===event.data.proposal.sha256);
    assert.equal(proposal.result.transferCents,'1000');assert.equal(result.status,'withdrawn');
    assert.equal(proposal.actor,event.actor);
    return 'withdrew the original $10 proposed change and retained the submitted proposal and its evidence in the edition history.';
  });
}
