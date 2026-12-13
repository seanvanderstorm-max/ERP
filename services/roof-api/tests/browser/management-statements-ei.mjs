import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,async({session,action,data,event,result,detail})=>{
    assert.equal(event.data.fromCenter,'SERVICE');assert.equal(event.data.toCenter,'INSTALL');
    assert.equal(result.transferCents,'1000');
    assert.equal(event.data.reference,data.reference);assert.ok(data.reference.trim());
    await post(session,action,{...data,toCenter:data.fromCenter},event,409);
    return 'proposed a supported $10 cost transfer from service to installation and refused a transfer back to the identical center.';
  });
}
