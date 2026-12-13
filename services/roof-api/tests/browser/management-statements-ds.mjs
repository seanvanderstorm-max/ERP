import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,event,action,data,detail})=>{
    const center=event.result.center;
    assert.equal(center.code,data.code);assert.equal(center.branchId,data.branchId);assert.equal(center.department,data.department);
    assert.deepEqual(detail.workbook.centers.find(x=>x.code===center.code),center);
    await post(session,action,{...data,code:'DUPLICATE',label:'Second name, same center'},event,409);
    return 'linked a cost center to its registered branch and department and rejected a second code for the same branch and department combination.';
  });
}
