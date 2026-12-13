import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {checkRecorded,intake,seasonal} from './operating-budgets-intake.mjs';

export async function verify(harness){
  const {planner,head}=await intake(harness);
  const weights=[...seasonal.weights];
  weights[0]-=1;
  await act(planner,'define_seasonality',{...seasonal,weights},{clientError:'Monthly percentages must add up to 100%.'});
  const event=await act(planner,'define_seasonality',seasonal);
  assert.deepEqual(event.data.weights,seasonal.weights);
  await checkRecorded(planner,event,head);await recordedScreen(planner,event);
  return 'refused monthly weights totaling 99.99 percent, saved the corrected 100 percent distribution, and reopened all twelve seasonal values.';
}
