import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    const proposal=detail.history.find(e=>e.sha256===event.data.proposal.sha256);
    assert.notEqual(proposal.actor,event.actor);assert.equal(event.data.decision,'approve');
    assert.equal(result.transferCents,'1000');
    return 'retained an independent approval for the replacement $10 transfer and linked it to the precise proposal edition.';
  },({admin,action,data,head})=>post(admin,action,data,head,409));
}
