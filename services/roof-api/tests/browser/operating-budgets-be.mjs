import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {account,annual,checkRecorded,department,intake} from './operating-budgets-intake.mjs';

export async function verify(harness){
  const {planner,head}=await intake(harness,[['define_account',account],['define_department',department]]);
  const event=await act(planner,'enter_annual_line',{...annual,department:department.code});
  assert.equal(event.data.annualCents,'1200001');assert.equal(event.data.department,'RES');
  await checkRecorded(planner,event,head);
  const row=await recordedScreen(planner,event);assert.match(await row.innerText(),/12,000\.01/);
  return 'entered a $12,000.01 residential reroof sales budget on account 4000 and reopened its exact cent amount and department in the saved edition.';
}
