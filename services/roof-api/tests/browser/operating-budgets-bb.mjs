import assert from 'node:assert/strict';
import {branchA2Id,branchBId} from '../../dist/tests/helpers/principals.js';
import {act} from './operating-budgets-driver.mjs';
import {checkRecorded,intake} from './operating-budgets-intake.mjs';

export async function verify(harness){
  const {planner,head}=await intake(harness);
  const select=planner.page.getByRole('combobox',{name:'Budget action',exact:true});
  await select.selectOption('register_branch');
  const branches=planner.page.getByRole('combobox',{name:'Branch',exact:true});
  await branches.locator('option[value="'+branchA2Id+'"]').waitFor({state:'attached'});
  assert.equal(await branches.locator('option[value="'+branchBId+'"]').count(),0);
  const event=await act(planner,'register_branch',{branchId:branchA2Id,reason:'Include this authorized branch in the operating plan.'});
  assert.equal(event.data.branchId,branchA2Id);
  await checkRecorded(planner,event,head);
  return 'selected a second authorized operating branch, verified its saved reference, and confirmed the branch picker excluded a different tenant’s branch.';
}
