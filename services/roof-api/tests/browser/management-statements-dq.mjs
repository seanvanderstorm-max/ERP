import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {branchBId} from '../../dist/tests/helpers/principals.js';
import {exercise} from './management-statements-team.mjs';
import {act,post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,event,detail,action,data})=>{
    assert.equal(event.result.branch.id,data.branchId);
    assert.deepEqual(detail.workbook.branches,[event.result.branch]);
    await post(session,action,data,event,409);
    const second=session.ctx.branchIds.find(id=>id!==data.branchId);
    const next=await act(session,action,{...data,branchId:second},{beforeSubmit:async form=>{
      const branch=form.getByLabel('Company branch',{exact:true});
      assert.equal(await branch.locator('option[value="'+branchBId+'"]').count(),0);
    }});
    assert.deepEqual(next.result.set.branches.map(r=>r.id),[data.branchId,second]);
    return 'registered two distinct accessible company branches, blocked a duplicate registration and excluded the other company’s branch from the picker.';
  });
}
