import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    const packet=detail.history.find(e=>e.sha256===event.data.packet.sha256);
    assert.notEqual(packet.actor,event.actor);assert.equal(result.packetSha256,packet.result.packetSha256);
    return 'required someone other than the preparer to approve the exact management packet fingerprint.';
  },({admin,action,data,head})=>post(admin,action,data,head,409));
}
