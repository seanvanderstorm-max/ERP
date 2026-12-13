import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    assert.match(result.packetSha256,/^[a-f0-9]{64}$/);
    assert.ok(detail.history.some(e=>e.sha256===event.data.commentary.sha256&&e.action==='write_management_commentary'));
    return 'prepared the statement packet from the saved commentary and retained the fingerprint of that precise set of results.';
  });
}
