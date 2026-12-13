import assert from 'node:assert/strict';
import {act,pin,recordedScreen} from './operating-budgets-driver.mjs';
import {actualCase,firstMonth,secondMonth} from './operating-budgets-actuals.mjs';

export async function verify(harness){
  const {session,sample,events}=await actualCase(harness,'CD',{scenario:true});
  await act(session,'build_rolling_outlook',{...sample,throughMonth:secondMonth},{status:409});
  const event=await act(session,'build_rolling_outlook',sample);
  const {months}=event.result;
  assert.equal(months.length,12);
  assert.equal(months[0].month,firstMonth);assert.equal(months[0].netIncomeCents,'37500');
  assert.deepEqual(months.map(m=>m.basis),['actual',...Array(11).fill('budget')]);
  const remaining=months.slice(1).reduce((sum,m)=>sum+BigInt(m.budgetNetIncomeCents),0n);
  assert.equal(event.result.netIncomeCents,String(remaining+37500n));await recordedScreen(session,event);
  const selection={...sample,scenarioComparison:pin(events.P9BY)};
  const modeled=await act(session,'build_rolling_outlook',selection);
  const periods=modeled.result.months;
  assert.deepEqual(periods.map(m=>m.basis),['actual',...Array(11).fill('scenario')]);
  assert.equal(periods[0].netIncomeCents,'37500');assert.equal(periods[0].scenarioComparison??null,null);
  assert.equal(modeled.result.scenarioComparison.sha256,events.P9BY.sha256);
  for(const period of periods.slice(1)){
    assert.equal(period.scenarioComparison.sha256,events.P9BY.sha256);
    assert.equal(BigInt(period.netIncomeCents)-BigInt(period.budgetNetIncomeCents),65500n);
  }
  assert.equal(BigInt(modeled.result.netIncomeCents)-BigInt(event.result.netIncomeCents),720500n);
  await act(session,'stress_sales',{scenario:pin(events.P9BU),changeBps:500,reason:'A revised sales assumption needs a new scenario comparison.'});
  await act(session,'build_rolling_outlook',selection,{status:409});
  await recordedScreen(session,modeled);
  return 'blocked a missing elapsed month, preserved $375 January actual earnings, modeled an additional $7,205 across eleven future months, and refused reusing a scenario comparison after its inputs changed.';
}
