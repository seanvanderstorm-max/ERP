import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {account,annual,checkRecorded,intake,seasonal} from './operating-budgets-intake.mjs';

export async function verify(harness){
  const {planner,head,entries}=await intake(harness,[['define_account',account],['enter_annual_line',annual],['define_seasonality',seasonal]]);
  const event=await act(planner,'spread_seasonal_line',{lineRef:annual.line,profile:seasonal.code,reason:'Use the seasonal profile for reroof sales.'});
  const {line}=event.result;
  assert.deepEqual(line.monthlyCents,['60000','60000','60000','60000','120000','120000','180001','180000','120000','120000','60000','60000']);
  assert.equal(line.annualCents,'1200001');
  assert.equal(entries.enter_annual_line.result.line.monthlyCents[0],'100001');
  await checkRecorded(planner,event,head);await recordedScreen(planner,event);
  return 'spread $12,000.01 across the season, allocated the rounding cent to the first peak month, and verified that the original evenly spread plan retained its own amounts.';
}
