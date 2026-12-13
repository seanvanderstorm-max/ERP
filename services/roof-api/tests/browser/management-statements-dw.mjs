import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,action,data,event,result,detail})=>{
    const {proof,accountAllocation}=result;
    assert.equal(proof.attribution.sha256,data.attribution.sha256);
    assert.equal(proof.seal.sha256,detail.workbook.close.seal.sha256);
    assert.equal(accountAllocation.account,'4000');assert.equal(accountAllocation.allocatedCents,'65000');
    assert.equal(accountAllocation.unassignedCents,'35000');assert.equal(accountAllocation.slices[0].center,'SERVICE');
    await post(session,action,data,event,409);
    return 'selected and reused the exact budget allocation backed by the same monthly close, assigned $650 revenue to service, left $350 unassigned and blocked duplicate reuse.';
  });
}
