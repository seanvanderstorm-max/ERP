import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,({event,result,detail,events})=>{
    assert.notEqual(event.actor,events.P9EB.actor);
    assert.equal(result.basisSha256,events.P9EB.result.basis.basisSha256);assert.equal(detail.workbook.state,'approved');
    assert.equal(result.incompleteAccounts,2);
    return 'required an independent reviewer, pinned the submitted figures by fingerprint and retained two explicit unassigned account balances in the approved basis.';
  },({admin,action,data,head})=>post(admin,action,data,head,409));
}
