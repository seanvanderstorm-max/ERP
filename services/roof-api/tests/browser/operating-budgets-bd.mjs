import assert from 'node:assert/strict';
import {act} from './operating-budgets-driver.mjs';
import {account,checkRecorded,intake} from './operating-budgets-intake.mjs';

export async function verify(harness){
  const {planner,head}=await intake(harness);
  const event=await act(planner,'define_account',account);
  assert.equal(event.data.code,'4000');
  assert.equal(event.data.label,'Roof replacement revenue');
  assert.equal(event.data.classification,'income');
  await checkRecorded(planner,event,head);
  return 'classified roof replacement sales as income and retained account 4000 with its name, reporting class and exact workbook edition.';
}
